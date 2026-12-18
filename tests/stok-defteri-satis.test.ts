// Sürekli stok defteri: satış düşüşü (ST1-2; src/lib/stok-defteri/cikis.ts, belge docs/STOK-DEFTERI.md, tasarım
// docs/planlar/surekli-stok.md §5.7, §7, §16). Satış günündeki reçete (üç kural ayrı ayrı), satış × reçete ve fire payı
// (ürüne özel fire, Ambalaj istisnası, formül ayın ayarıyla), HİZMET ve eski ürün düşmez, bekleyen satış, zayi / ikram /
// iptal tek kaynak kuralı, online siparişin günlere bölünmesi, eldeki stok = başlangıç − düşüş ve hareket geçmişi,
// "Yeniden sayılmalı" sayım anındaki birimle, Marina çapraz denetimi (Tahmini stokla aynı girdilerde aynı miktar) ve
// recipe_items'a yazan her yolun sürüm yazdığının denetimi.
// Çalıştırma: npx tsx --test tests/stok-defteri-satis.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

import type { Settings } from "../src/lib/calc/types";
import { DEFAULT_SETTINGS } from "../src/lib/constants";
import {
  ledgerOutflows,
  moveHistory,
  moveSourceText,
  onHand,
  pendingTotals,
  recipeOnDay,
  unitAtCount,
  type LedgerOpening,
  type LedgerOutflowInput,
  type RecipeVersionInput,
} from "../src/lib/stok-defteri";
import { estimateStock, type StockEstimateInput } from "../src/lib/stock-estimate";
import { semaKaynagi } from "./helpers/bolunmus-kaynak";

const close = (actual: number, expected: number, label: string, tol = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)), `${label}: beklenen ${expected}, bulunan ${actual}`);

// Malzemeler: süt (ml), çekirdek (gr), bardak (adet; Ambalaj), şurup (ml)
const SUT = 1;
const KAHVE = 2;
const BARDAK = 3;
const SURUP = 4;
// Ürünler: Latte (süt, çekirdek, bardak), Espresso (çekirdek), Cookie (reçetesi boş), Karamel latte (formüllü şurup)
const LATTE = 10;
const ESPRESSO = 11;
const COOKIE = 12;
const KARAMEL = 13;

const settings = (over: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, fire: 0.05, fireExcludesPackaging: false, ...over });

function input(over: Partial<LedgerOutflowInput> = {}): LedgerOutflowInput {
  return {
    branchId: "tuzla",
    startsOn: "2026-12-01",
    to: "2026-12-10",
    receivedDays: ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-06", "2026-12-08", "2026-12-09"],
    closedDays: ["2026-12-07"],
    sales: [],
    panelWaste: [],
    asilposWaste: [],
    online: null,
    recipe: [
      { productId: LATTE, ingredientId: SUT, qty: 200 },
      { productId: LATTE, ingredientId: KAHVE, qty: 18 },
      { productId: LATTE, ingredientId: BARDAK, qty: 1 },
      { productId: ESPRESSO, ingredientId: KAHVE, qty: 9 },
      { productId: KARAMEL, ingredientId: SURUP, qty: 0, qtyExpr: "2*pompa" },
    ],
    versions: [],
    fireOverride: new Map(),
    packaging: new Set([BARDAK]),
    settingsFor: () => settings(),
    ...over,
  };
}

const sale = (date: string, productId: number | null, qty: number, posName = "SATIR", extra: Partial<LedgerOutflowInput["sales"][number]> = {}) => ({ date, posName, productId, isService: false, qty, ...extra });
const total = (r: ReturnType<typeof ledgerOutflows>, id: number, kind?: string) =>
  -(r.moves.get(id) ?? []).filter((m) => !kind || m.kind === kind).reduce((a, m) => a + m.qty, 0);

// ---------------------------------------------------------------- Satış günündeki reçete (§5.7)

const v = (day: string, source: RecipeVersionInput["source"], before: number | null, after: number): RecipeVersionInput => ({
  productId: LATTE,
  day,
  source,
  before: { items: before === null ? [] : [{ ingredientId: KAHVE, qty: before }] },
  after: { items: [{ ingredientId: KAHVE, qty: after }] },
});
const today = [{ ingredientId: KAHVE, qty: 22 }];

test("reçete kural 1: satıştan önce (ya da aynı iş gününde) sürüm varsa en sonuncusunun after'ı", () => {
  const versions = [v("2026-12-03", "edit", 18, 19), v("2026-12-10", "edit", 19, 20)];
  assert.deepEqual(recipeOnDay(versions, today, "2026-12-05"), { items: [{ ingredientId: KAHVE, qty: 19 }], rule: "once" });
  assert.deepEqual(recipeOnDay(versions, today, "2026-12-10"), { items: [{ ingredientId: KAHVE, qty: 20 }], rule: "once" }, "aynı iş gününde yazılan sürüm o günün satışına girer");
  assert.deepEqual(recipeOnDay(versions, today, "2026-12-20"), { items: [{ ingredientId: KAHVE, qty: 20 }], rule: "once" });
});

test("reçete kural 2: tek sürüm, o da satıştan sonra → before'u düşer, bugünkü reçete düşmez (tasarımın örneği)", () => {
  const versions = [v("2026-12-15", "edit", 18, 20)];
  assert.deepEqual(recipeOnDay(versions, today, "2026-12-05"), { items: [{ ingredientId: KAHVE, qty: 18 }], rule: "sonra" }, "5 Aralık 18 g");
  assert.deepEqual(recipeOnDay(versions, today, "2026-12-16"), { items: [{ ingredientId: KAHVE, qty: 20 }], rule: "once" }, "16 Aralık 20 g");
  // Satış düşüşüyle: 5 Aralık 18 g, 16 Aralık 20 g (bugünkü 22 g hiçbirinde değil)
  const r = ledgerOutflows(
    input({
      to: "2026-12-20",
      recipe: [{ productId: LATTE, ingredientId: KAHVE, qty: 22 }],
      versions,
      sales: [sale("2026-12-05", LATTE, 1), sale("2026-12-16", LATTE, 1)],
    }),
  );
  close(total(r, KAHVE, "satis"), 18 + 20, "satış düşüşü günün reçetesiyle");
  assert.deepEqual(r.rules, { once: 1, sonra: 1, acilis: 0, ileri: 0, bugun: 0 });
});

test("reçete kural 2 istisnası: ilk sürüm ürünün açılışı (create, before boş) ve satıştan sonra → after'ı", () => {
  const versions = [v("2026-12-12", "create", null, 17)];
  assert.deepEqual(recipeOnDay(versions, today, "2026-12-05"), { items: [{ ingredientId: KAHVE, qty: 17 }], rule: "acilis" });
});

test("boş reçete: Satışlar'dan reçetesiz açılan ürüne sonradan reçete yazılınca geçmiş satışlar da düşer (§7.1)", () => {
  // "Yeni ürün aç" ürünü reçetesiz açar: boş reçete sürüm yazmaz; 8 Aralık'ta ürün kartından ilk reçete `edit`, before boş
  const cookie = (day: string, source: RecipeVersionInput["source"], before: number | null, after: number | null): RecipeVersionInput => ({
    productId: COOKIE,
    day,
    source,
    before: { items: before === null ? [] : [{ ingredientId: KAHVE, qty: before }] },
    after: { items: after === null ? [] : [{ ingredientId: KAHVE, qty: after }] },
  });
  const written = [cookie("2026-12-08", "edit", null, 30)];
  assert.deepEqual(recipeOnDay(written, [{ ingredientId: KAHVE, qty: 30 }], "2026-12-03"), { items: [{ ingredientId: KAHVE, qty: 30 }], rule: "ileri" });
  // Reçete yazılmadan önce: bekleyen; yazıldıktan sonra: 2–7 Aralık satışları da düşer, bekleyen kalmaz
  const before = ledgerOutflows(input({ sales: [sale("2026-12-03", COOKIE, 5, "COOKIE", { productName: "Cookie" })] }));
  assert.equal(before.pending.length, 1, "reçete yazılmadan bekleyen");
  const after = ledgerOutflows(
    input({
      recipe: [...input().recipe, { productId: COOKIE, ingredientId: KAHVE, qty: 30 }],
      versions: written,
      sales: [sale("2026-12-03", COOKIE, 5, "COOKIE", { productName: "Cookie" }), sale("2026-12-09", COOKIE, 1, "COOKIE", { productName: "Cookie" })],
    }),
  );
  assert.deepEqual(after.pending, [], "reçete yazılınca bekleyen kalmaz");
  close(total(after, KAHVE, "satis"), 6 * 30, "geçmiş gün de düşer");
  assert.equal(after.rules.ileri, 1);
  assert.equal(after.rules.once, 1);
  // Sürüm yazmayan eski yolla yazılmış reçete: sürüm yok → bugünkü reçete (kural 3)
  assert.deepEqual(recipeOnDay([], [{ ingredientId: KAHVE, qty: 30 }], "2026-12-03").rule, "bugun");
  // Reçete boşaltılıp sonra yeniden yazıldıysa arada satılan da sonraki ilk dolu reçeteyle düşer
  const emptied = [cookie("2026-12-02", "edit", 25, null), cookie("2026-12-08", "edit", null, 30)];
  assert.deepEqual(recipeOnDay(emptied, [{ ingredientId: KAHVE, qty: 30 }], "2026-12-01"), { items: [{ ingredientId: KAHVE, qty: 25 }], rule: "sonra" }, "boşaltılmadan önce: eski reçete");
  assert.deepEqual(recipeOnDay(emptied, [{ ingredientId: KAHVE, qty: 30 }], "2026-12-05"), { items: [{ ingredientId: KAHVE, qty: 30 }], rule: "ileri" });
  // Hiç yazılmadıysa bekler
  assert.deepEqual(recipeOnDay([cookie("2026-12-02", "edit", 25, null)], [], "2026-12-05"), { items: [], rule: "once" });
});

test("reçete kural 3: ürünün hiç sürümü yoksa bugünkü reçete", () => {
  assert.deepEqual(recipeOnDay([], today, "2026-12-05"), { items: today, rule: "bugun" });
  // Başka ürünün sürümü bu ürünü etkilemez
  const r = ledgerOutflows(input({ versions: [{ ...v("2026-12-15", "edit", 1, 2), productId: ESPRESSO }], sales: [sale("2026-12-02", LATTE, 1)] }));
  close(total(r, KAHVE, "satis"), 18, "Latte bugünkü reçeteyle");
  assert.equal(r.rules.bugun, 1);
});

// ---------------------------------------------------------------- Satış (test stratejisi 3)

test("satış: reçete × adet, fire ayrı hareket; formül satışın ayının ayarıyla; başlangıçtan önce ve sondan sonra okunmaz", () => {
  const r = ledgerOutflows(
    input({
      sales: [
        sale("2026-12-02", LATTE, 10, "LATTE M"),
        sale("2026-12-03", ESPRESSO, 20, "ESPRESSO"),
        sale("2026-12-03", KARAMEL, 2, "KARAMEL"),
        sale("2026-11-30", LATTE, 100, "LATTE M"),
        sale("2026-12-11", LATTE, 100, "LATTE M"),
      ],
      settingsFor: (month) => settings(month === "2026-12" ? { pompa: 12 } : {}),
    }),
  );
  close(total(r, SUT, "satis"), 2000, "süt 10 × 200");
  close(total(r, SUT, "fire"), 100, "süt fire %5");
  close(total(r, KAHVE, "satis"), 10 * 18 + 20 * 9, "çekirdek");
  close(total(r, SURUP, "satis"), 2 * 2 * 12, "formül Aralık'ın ayarıyla (pompa 12)");
  const latte = r.moves.get(SUT)!;
  assert.deepEqual(
    latte.map((m) => [m.date, m.kind, m.ref]),
    [
      ["2026-12-02", "satis", "gun-sonu:2026-12-02"],
      ["2026-12-02", "fire", "gun-sonu:2026-12-02"],
    ],
    "gün + tür + kaynak başına bir hareket",
  );
  assert.ok(latte.every((m) => m.qty < 0), "çıkış eksi");
});

test("fire: ürüne özel fire genelin yerine; Ambalaj ayar açıksa fire almaz; oran satışın ayınınki", () => {
  const sales = [sale("2026-12-02", LATTE, 10), sale("2026-12-02", ESPRESSO, 10)];
  const own = ledgerOutflows(input({ sales, fireOverride: new Map([[ESPRESSO, 0.2]]) }));
  close(total(own, KAHVE, "fire"), 10 * 18 * 0.05 + 10 * 9 * 0.2, "Espresso kendi fire'ıyla");
  close(total(own, BARDAK, "fire"), 10 * 0.05, "ayar kapalı: ambalaj da fire alır");
  const pack = ledgerOutflows(input({ sales, settingsFor: () => settings({ fireExcludesPackaging: true }) }));
  close(total(pack, BARDAK, "fire"), 0, "Ambalaj'a fire yok");
  close(total(pack, SUT, "fire"), 100, "öbür kalemlere fire var");
  const monthly = ledgerOutflows(
    input({ startsOn: "2026-12-01", to: "2027-01-05", sales: [sale("2026-12-31", ESPRESSO, 10), sale("2027-01-02", ESPRESSO, 10)], settingsFor: (m) => settings({ fire: m === "2027-01" ? 0.1 : 0.05 }) }),
  );
  close(total(monthly, KAHVE, "fire"), 90 * 0.05 + 90 * 0.1, "her ay kendi oranıyla");
});

test("HİZMET ve eski ürün düşmez ve bekleyen sayılmaz; bağlanmamış ve reçetesiz satır bekleyen satıştır", () => {
  const r = ledgerOutflows(
    input({
      sales: [
        sale("2026-12-02", null, 2, "KARAOKE KİŞİ", { isService: true }),
        sale("2026-12-02", null, 4, "ESKİ KEK", { legacy: true }),
        sale("2026-12-03", null, 3, "PUMPKIN LATTE"),
        sale("2026-12-04", null, 1, "pumpkin  latte"),
        sale("2026-12-03", COOKIE, 5, "COOKIE", { productName: "Cookie" }),
        sale("2026-12-03", LATTE, 1),
      ],
    }),
  );
  assert.deepEqual(r.skipped, { service: 2, legacy: 4 });
  assert.deepEqual(
    r.pending.map((p) => [p.kind, p.name, p.qty, p.lines, p.first, p.last]),
    [
      ["eslesmedi", "PUMPKIN LATTE", 4, 2, "2026-12-03", "2026-12-04"],
      ["recetesiz", "Cookie", 5, 1, "2026-12-03", "2026-12-03"],
    ],
  );
  assert.deepEqual(pendingTotals(r.pending), { qty: 9, lines: 3, names: 2 });
  close(total(r, KAHVE), 18 * 1.05, "yalnız Latte düştü");
});

test("gün sonu gelmeyen gün sayılır (kapalı işaretli gün ve bugün hariç); son gün sonu", () => {
  const r = ledgerOutflows(input());
  assert.deepEqual(r.missingDays, ["2026-12-05"]);
  assert.equal(r.lastDay, "2026-12-09");
});

// ---------------------------------------------------------------- Zayi / ikram / iptal (test stratejisi 4)

test("zayi / ikram / iptal: panelin ürün ikramı gün sonu gelen günde sayılmaz; hammadde zayisi çarpanla; fire eklenmez", () => {
  const r = ledgerOutflows(
    input({
      panelWaste: [
        { id: 1, date: "2026-12-02", kind: "zayi", productId: null, ingredientId: SUT, name: "Süt", qty: 1.5, factor: 1000 },
        // Gün sonu gelen gün: AsilPOS'taki sayılır, panelinki sayılmaz
        { id: 2, date: "2026-12-03", kind: "ikram", productId: LATTE, ingredientId: null, name: "Latte M", qty: 2, factor: 1 },
        // Gün sonu gelmeyen gün: panelinki sayılır
        { id: 3, date: "2026-12-05", kind: "ikram", productId: LATTE, ingredientId: null, name: "Latte M", qty: 1, factor: 1 },
        // Ürün zayisi her zaman
        { id: 4, date: "2026-12-06", kind: "zayi", productId: LATTE, ingredientId: null, name: "Latte M", qty: 1, factor: 1 },
        // Reçetesiz ürünün zayisi bekler
        { id: 5, date: "2026-12-06", kind: "zayi", productId: COOKIE, ingredientId: null, name: "Cookie", qty: 1, factor: 1 },
      ],
      asilposWaste: [
        { date: "2026-12-08", kind: "ikram", posName: "LATTE M", productId: LATTE, qty: 1 },
        { date: "2026-12-08", kind: "zayi", posName: "ESPRESSO", productId: ESPRESSO, qty: 2 },
        { date: "2026-12-09", kind: "zayi", posName: "LATTE M", productId: LATTE, qty: 1, iptal: true },
        { date: "2026-12-09", kind: "ikram", posName: "TADIM", productId: null, qty: 1 },
        { date: "2026-12-09", kind: "ikram", posName: "ESKİ KEK", productId: null, legacy: true, qty: 2 },
      ],
    }),
  );
  close(total(r, SUT, "zayi"), 1500 + 200, "süt zayisi 1,5 LT + Latte zayisi");
  close(total(r, SUT, "ikram"), 200 + 200, "5 Aralık panel ikramı + 8 Aralık AsilPOS ikramı (3 Aralık paneldeki sayılmadı)");
  close(total(r, SUT, "iptal"), 200, "hazırlanıp iptal");
  close(total(r, KAHVE, "zayi"), 18 + 2 * 9, "AsilPOS'ta zayi yazılan Espresso");
  close(total(r, SUT, "fire"), 0, "zayi ve ikrama fire eklenmez");
  assert.deepEqual(
    r.moves.get(SUT)!.find((m) => m.kind === "zayi" && m.date === "2026-12-02")!.ref,
    "zayi:1",
    "panel kaydına bağlı",
  );
  assert.deepEqual(
    r.pending.map((p) => [p.kind, p.name, p.qty]),
    [
      ["eslesmedi", "TADIM", 1],
      ["recetesiz", "Cookie", 1],
    ],
  );
  assert.equal(r.skipped.legacy, 2, "eski ürün ikramı bekleyen sayılmaz");
});

// ---------------------------------------------------------------- Online (§7.3)

test("online: kasadan geçmeyen sipariş ay kaydının kapsadığı günlere eşit bölünür, fire'la; siteye bağlı değilse hiç yok", () => {
  const month = { month: "2026-12", through: "2026-12-04", orders: 6, tillOrders: 2, lines: [{ productId: LATTE, name: "Latte M", qty: 8 }, { productId: null, name: "Menüde yok", qty: 1 }] };
  const r = ledgerOutflows(input({ online: [month] }));
  close(total(r, SUT, "online"), 8 * 200, "8 Latte");
  close(total(r, SUT, "fire"), 8 * 200 * 0.05, "online'a da fire");
  assert.deepEqual(
    r.moves
      .get(SUT)!
      .filter((m) => m.kind === "online")
      .map((m) => [m.date, m.qty, m.ref]),
    [
      ["2026-12-01", -400, "online:2026-12"],
      ["2026-12-02", -400, "online:2026-12"],
      ["2026-12-03", -400, "online:2026-12"],
      ["2026-12-04", -400, "online:2026-12"],
    ],
  );
  assert.deepEqual(r.online, { orders: 6, tillOrders: 2, months: ["2026-12"] });
  assert.ok(r.pending.some((p) => p.name === "Menüde yok"));
  const none = ledgerOutflows(input({ online: null }));
  assert.equal(none.online, null);
  assert.equal(
    [...none.moves.values()].flat().some((m) => m.kind === "online"),
    false,
  );
});

// ---------------------------------------------------------------- Eldeki stok = başlangıç − düşüş

/** Kasım sayımı: süt 10 LT (iki katman), çekirdek 2 KG, bardak 100 ADET */
function opening(): LedgerOpening {
  const L = (ingredientId: number, name: string, unit: "ml" | "gr" | "adet", countUnit: string, factor: number, layers: [number, number][], fallbackUnit: number) => ({
    ingredientId,
    name,
    group: "G",
    unit,
    countUnit,
    factor,
    qty: layers.reduce((a, [q]) => a + q, 0),
    layers: layers.map(([qty, unitCost]) => ({ qty, unitCost, date: "2026-12-01", kind: "baslangic" as const, ref: null, estimated: false })),
    value: layers.reduce((a, [q, c]) => a + q * c, 0),
    fallbackUnit,
  });
  return {
    month: "2026-11",
    startsOn: "2026-12-01",
    lines: [
      L(SUT, "Süt", "ml", "LT", 1000, [
        [4000, 0.03],
        [6000, 0.04],
      ], 0.05),
      L(KAHVE, "Espresso çekirdeği", "gr", "KG", 1000, [[2000, 0.4]], 0.5),
      L(BARDAK, "Bardak M", "adet", "ADET", 1, [[100, 2]], 2.5),
    ],
    extras: [],
    value: 4000 * 0.03 + 6000 * 0.04 + 800 + 200,
    complete: true,
  };
}

test("eldeki stok: başlangıç − satış düşüşü, FIFO değeriyle; hareket geçmişi yürüyen bakiyeyle", () => {
  const o = opening();
  const r = ledgerOutflows(input({ sales: [sale("2026-12-02", LATTE, 10), sale("2026-12-04", LATTE, 20)] }));
  const lines = onHand(o, r.moves, () => undefined);
  const sut = lines.find((l) => l.ingredientId === SUT)!;
  close(sut.qty, 10_000 - 30 * 200 * 1.05, "süt bakiyesi");
  close(sut.countQty, 3.7, "3,7 LT");
  close(sut.openingCountQty, 10, "başlangıç 10 LT");
  close(sut.outCountQty, 6.3, "düşen 6,3 LT");
  // FIFO: 6300 ml = 4000 @0,03 + 2300 @0,04 → kalan 3700 @0,04
  close(sut.value, 3700 * 0.04, "kalan en yeni katman");
  assert.deepEqual(sut.last, { date: "2026-12-04", kind: "fire" });
  const hist = moveHistory(sut);
  assert.deepEqual(
    hist.map((h) => [h.date, h.kind, Math.round(h.qty * 1000) / 1000, Math.round(h.balance * 1000) / 1000]),
    [
      ["2026-12-01", "baslangic", 10, 10],
      ["2026-12-02", "satis", -2, 8],
      ["2026-12-02", "fire", -0.1, 7.9],
      ["2026-12-04", "satis", -4, 3.9],
      ["2026-12-04", "fire", -0.2, 3.7],
    ],
    "başlangıç katmanları tek satır",
  );
  close(hist[0].value, 4000 * 0.03 + 6000 * 0.04, "başlangıç değeri");
  assert.equal(moveSourceText(hist[1].ref), "AsilPOS gün sonu");
  assert.equal(moveSourceText(null), "Başlangıç sayımı");
  assert.equal(moveSourceText("zayi:4"), "Zayi & ikram kaydı");
  assert.match(moveSourceText("online:2026-12"), /^Online siparişler \(Aralık 2026\)$/);
  // Eksi bakiye (K6): katman kalmayınca eksik parti ay sonu fiyatıyla
  const big = onHand(o, ledgerOutflows(input({ sales: [sale("2026-12-02", ESPRESSO, 300)] })).moves).find((l) => l.ingredientId === KAHVE)!;
  close(big.qty, 2000 - 300 * 9 * 1.05, "eksi");
  assert.ok(big.qty < 0);
  close(big.value, big.qty * 0.5, "eksik parti ay sonu fiyatıyla");
});

test("'Yeniden sayılmalı' sayım anındaki birimle: KG sayılıp sonra adet'e çevrilen malzemenin düşüşü bakiyeye karışmaz", () => {
  const o = opening();
  // Açılış satırının birimi sayımın çarpanından (KG, 1000 → gr); bugünkü birim adet
  assert.equal(unitAtCount("adet", 1000, "KG"), "gr");
  const r = ledgerOutflows(input({ sales: [sale("2026-12-02", ESPRESSO, 10)] }));
  const units = new Map([[KAHVE, "adet" as const]]);
  const lines = onHand(o, r.moves, (id) => units.get(id));
  const kahve = lines.find((l) => l.ingredientId === KAHVE)!;
  assert.equal(kahve.recount, true, "yeniden sayılmalı");
  assert.equal(kahve.held, 2, "satış ve fire hareketi bakiyeye katılmadı");
  assert.equal(kahve.countQty, 2, "sayıldığı birimle (2 KG), düşülmeden");
  assert.equal(kahve.countUnit, "KG");
  const sut = lines.find((l) => l.ingredientId === SUT)!;
  assert.equal(sut.recount, false);
  assert.equal(sut.held, 0);
  // Birimi aynı ailede kalan (gr → ml) yeniden sayım istemez, düşüş sürer
  const same = onHand(o, r.moves, (id) => (id === KAHVE ? "ml" : undefined)).find((l) => l.ingredientId === KAHVE)!;
  assert.equal(same.recount, false);
  close(same.qty, 2000 - 90 * 1.05, "düştü");
});

// ---------------------------------------------------------------- Marina çapraz denetimi (test stratejisi 10)

/** Tahmini stoğun testindeki Marina örneği (tests/stok-tahmini.test.ts base), faturasız (defter ST1-2'de fatura almaz) */
function marina(): StockEstimateInput {
  return {
    branchId: "marina",
    today: "2026-12-10",
    asilposFrom: "2026-11-22",
    receivedDays: ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-06", "2026-12-08", "2026-12-09"],
    closedDays: ["2026-12-07"],
    ingredients: [
      { id: SUT, name: "Süt", unit: "ml", countUnit: "LT", category: "Süt ürünleri", sortOrder: 1 },
      { id: KAHVE, name: "Espresso çekirdeği", unit: "gr", countUnit: "KG", category: "Kahve", sortOrder: 2 },
      { id: BARDAK, name: "Bardak M", unit: "adet", countUnit: "ADET", category: "Ambalaj", sortOrder: 3 },
    ],
    counts: [
      { month: "2026-11", ingredientId: SUT, qty: 10, factor: 1000 },
      { month: "2026-11", ingredientId: KAHVE, qty: 2, factor: 1000 },
      { month: "2026-11", ingredientId: BARDAK, qty: 100, factor: 1 },
    ],
    purchases: [],
    sales: [
      { date: "2026-12-02", posName: "LATTE M", productId: LATTE, isService: false, qty: 10 },
      { date: "2026-12-03", posName: "ESPRESSO", productId: ESPRESSO, isService: false, qty: 20 },
      { date: "2026-12-03", posName: "COOKIE", productId: COOKIE, isService: false, qty: 5 },
      { date: "2026-12-04", posName: "PUMPKIN LATTE", productId: null, isService: false, qty: 3 },
      { date: "2026-12-04", posName: "KARAOKE KİŞİ", productId: null, isService: true, qty: 2 },
      { date: "2026-11-30", posName: "LATTE M", productId: LATTE, isService: false, qty: 100 },
    ],
    panelWaste: [
      { date: "2026-12-02", kind: "zayi", productId: null, ingredientId: SUT, name: "Süt", qty: 1.5, factor: 1000 },
      { date: "2026-12-03", kind: "ikram", productId: LATTE, ingredientId: null, name: "Latte M", qty: 2, factor: 1 },
      { date: "2026-12-05", kind: "ikram", productId: LATTE, ingredientId: null, name: "Latte M", qty: 1, factor: 1 },
      { date: "2026-12-06", kind: "zayi", productId: LATTE, ingredientId: null, name: "Latte M", qty: 1, factor: 1 },
      { date: "2026-11-28", kind: "zayi", productId: null, ingredientId: SUT, name: "Süt", qty: 5, factor: 1000 },
    ],
    asilposWaste: [
      { date: "2026-12-08", kind: "ikram", posName: "LATTE M", productId: LATTE, qty: 1 },
      { date: "2026-12-08", kind: "zayi", posName: "ESPRESSO", productId: ESPRESSO, qty: 2 },
      { date: "2026-12-09", kind: "ikram", posName: "TADIM", productId: null, qty: 1 },
    ],
    online: {
      months: [{ month: "2026-12", through: "2026-12-08", orders: 4, tillOrders: 1, lines: [{ productId: LATTE, name: "Latte M", qty: 4 }] }],
    },
    recipe: [
      { productId: LATTE, ingredientId: SUT, qty: 200 },
      { productId: LATTE, ingredientId: KAHVE, qty: 18 },
      { productId: LATTE, ingredientId: BARDAK, qty: 1 },
      { productId: ESPRESSO, ingredientId: KAHVE, qty: 9 },
    ],
    fireRate: 0.05,
    fireExcludesPackaging: true,
    thresholds: new Map(),
  };
}

/** Tahmini stoğun girdisinden defterin girdisi ve açılışı (aynı satırlar, aynı reçete, Marina) */
function ledgerFrom(e: StockEstimateInput, over: Partial<LedgerOutflowInput> = {}) {
  const startsOn = "2026-12-01";
  const flows = ledgerOutflows({
    branchId: "marina",
    startsOn,
    to: e.today,
    receivedDays: e.receivedDays,
    closedDays: e.closedDays,
    sales: e.sales,
    panelWaste: e.panelWaste,
    asilposWaste: e.asilposWaste,
    online: e.online ? e.online.months : null,
    recipe: e.recipe,
    versions: [],
    fireOverride: new Map(),
    packaging: new Set(e.ingredients.filter((i) => i.category === "Ambalaj").map((i) => i.id)),
    settingsFor: () => settings({ fire: e.fireRate, fireExcludesPackaging: !!e.fireExcludesPackaging }),
    ...over,
  });
  const o: LedgerOpening = {
    month: "2026-11",
    startsOn,
    lines: e.counts.map((c) => {
      const ing = e.ingredients.find((i) => i.id === c.ingredientId)!;
      const qty = c.qty * (c.factor ?? 1);
      return { ingredientId: ing.id, name: ing.name, group: "G", unit: ing.unit, countUnit: ing.countUnit!, factor: c.factor ?? 1, qty, layers: [{ qty, unitCost: 1, date: startsOn, kind: "baslangic", ref: null, estimated: false }], value: qty, fallbackUnit: 1 };
    }),
    extras: [],
    value: 0,
    complete: true,
  };
  return { flows, lines: onHand(o, flows.moves) };
}

test("çapraz denetim (Marina): aynı girdilerde defterin miktarı Tahmini stok'un miktarına eşit", () => {
  const e = marina();
  const est = estimateStock(e);
  const { flows, lines } = ledgerFrom(e);
  for (const id of [SUT, KAHVE, BARDAK]) {
    const a = est.lines.find((l) => l.ingredientId === id)!;
    const b = lines.find((l) => l.ingredientId === id)!;
    close(b.qty, a.estimate!, `malzeme ${id}`);
  }
  // Düşmeyenler ve bekleyenler aynı satırlar
  assert.equal(est.unmatched.qty, 3 + 1, "Tahmini: bağlanmamış satış + AsilPOS ikramı");
  assert.equal(
    flows.pending.filter((p) => p.kind === "eslesmedi").reduce((a, p) => a + p.qty, 0),
    est.unmatched.qty,
  );
  assert.equal(
    flows.pending.filter((p) => p.kind === "recetesiz").reduce((a, p) => a + p.qty, 0),
    est.noRecipe.qty,
  );
});

test("çapraz denetim: tanımlı farklar yalnız reçete geçmişi, ürüne özel fire ve eski ürünün bekleyen sayılmaması", () => {
  const e = marina();
  const est = estimateStock(e);
  const at = (lines: ReturnType<typeof onHand>, id: number) => lines.find((l) => l.ingredientId === id)!.qty;
  // Reçete geçmişi: Latte'nin çekirdeği 12 Aralık'ta 18'den 20'ye çıktı; Tahmini bugünkü (20) reçeteyle düşer, defter
  // satış gününün reçetesiyle (18)
  const today20 = { ...e, recipe: e.recipe.map((r) => (r.productId === LATTE && r.ingredientId === KAHVE ? { ...r, qty: 20 } : r)) };
  const versions: RecipeVersionInput[] = [{ productId: LATTE, day: "2026-12-12", source: "edit", before: { items: e.recipe.filter((r) => r.productId === LATTE) }, after: { items: today20.recipe.filter((r) => r.productId === LATTE) } }];
  const hist = ledgerFrom(today20, { versions, to: e.today });
  const estToday = estimateStock(today20);
  close(at(hist.lines, KAHVE), est.lines.find((l) => l.ingredientId === KAHVE)!.estimate!, "defter eski reçeteyle = Tahmini'nin 18 g'lık hesabı");
  assert.ok(estToday.lines.find((l) => l.ingredientId === KAHVE)!.estimate! < at(hist.lines, KAHVE), "Tahmini bugünkü reçeteyle daha çok düşer");
  // Ürüne özel fire: yalnız o ürünün fire payı ayrılır
  const own = ledgerFrom(e, { fireOverride: new Map([[ESPRESSO, 0.1]]) });
  close(at(own.lines, KAHVE), est.lines.find((l) => l.ingredientId === KAHVE)!.estimate! - 20 * 9 * 0.05, "Espresso %10 fire");
  close(at(own.lines, SUT), est.lines.find((l) => l.ingredientId === SUT)!.estimate!, "süt aynı");
  // Eski ürün: Tahmini "bağlanmamış" sayar, defter saymaz; miktar aynı
  const legacy = { ...e, sales: e.sales.map((s) => (s.posName === "PUMPKIN LATTE" ? { ...s, legacy: true } : s)) };
  const l = ledgerFrom(legacy);
  close(at(l.lines, SUT), est.lines.find((x) => x.ingredientId === SUT)!.estimate!, "miktar aynı");
  assert.equal(l.flows.skipped.legacy, 3);
  assert.equal(
    l.flows.pending.some((p) => p.name === "PUMPKIN LATTE"),
    false,
  );
});

// ---------------------------------------------------------------- recipe_items'a yazan her yol sürüm yazar (§5.7)

const SRC = join(process.cwd(), "src");
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

test("recipe_items'a yazan her yol aynı işlemde reçete sürümü yazar (yeni yazma yolu eklenirse bu liste güncellenir)", () => {
  const writes = /\.(insert|update|delete)\(\s*s\.recipeItems\b|(insert into|update|delete from)\s+"?recipe_items"?/i;
  const writers = walk(SRC)
    .filter((f) => writes.test(readFileSync(f, "utf8")))
    .map((f) => relative(process.cwd(), f))
    .sort();
  assert.deepEqual(writers, ["src/server/actions/products.ts", "src/server/actions/recipe-requests.ts", "src/server/data/product-create.ts"], "recipe_items'a yazan dosyalar");
  for (const f of writers) {
    const src = readFileSync(join(process.cwd(), f), "utf8");
    assert.match(src, /recordRecipeVersion\(tx,/, `${f}: aynı işlemde sürüm yazar`);
  }
  // Ürün açılışının sürümü `create` (kural 2'nin istisnası), ürün kartı `edit`, onaylanan öneri `approval`
  assert.match(readFileSync(join(process.cwd(), "src/server/data/product-create.ts"), "utf8"), /source: "create"/);
  assert.match(readFileSync(join(process.cwd(), "src/server/actions/products.ts"), "utf8"), /source: "edit"/);
  assert.match(readFileSync(join(process.cwd(), "src/server/actions/recipe-requests.ts"), "utf8"), /source: "approval"/);
  // Sürümsüz değişiklik yolu yok: malzeme reçetede varken silinemez (restrict), ürün yalnız satışı yoksa silinir
  const schema = semaKaynagi();
  assert.match(schema, /ingredientId: integer\("ingredient_id"\)\s*\.notNull\(\)\s*\.references\(\(\) => ingredients\.id, \{ onDelete: "restrict" \}\)/);
});
