// AsilPOS'ta şirket kartıyla girilen harcamalar (AsilPOS 0.35.0, 6 Aralık 2026; sahibin isteği "harcamaya kredi kartı da
// ekle, kasadaki şirket kartı yaz"): gövdenin `companyCardExpenses` alanı isteğe bağlı okunur, bozuk gelen günü reddetmez;
// kart harcaması `cashMoves`'ta değildir, Kasadan çıkanlar'ın ve otomatik Kasa raporunun nakdine girmez; Aylık harcamalar
// planı (kimlikle; yeniden gönderim eklemez, tutar ya da gün değişince günceller, listede olmayan günün kaydı kalkar).
// Veritabanı tarafı tests/asilpos-sirket-karti-db.test.ts'te.
// Çalıştırma: npx tsx --test tests/asilpos-sirket-karti.test.ts

import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { cardCategoryDecision, cardExpenseLines, cardTwinIds, planAsilposCardExpenses, unwrittenCardExpenses, unwrittenCardReasonText, type CardTwinEntry } from "../src/lib/asilpos/card-expenses";
import { planAsilposCashOuts } from "../src/lib/asilpos/cash-moves";
import { parsePosDay, type PosCompanyCardExpense } from "../src/lib/asilpos/day";
import { asilposDayDetail, CARD_LINES_MAX, companyCardSection } from "../src/lib/asilpos/gun-ayrinti";
import { autoValuesOf } from "../src/lib/asilpos/gun-sonu";
import { ANA_PARA_BICIMI } from "../src/lib/para";

import { turkceKaynak } from "./helpers/turkce-kaynak";

const read = turkceKaynak;
const NOW = new Date("2026-11-23T12:00:00+03:00");
const golden = () => JSON.parse(read("tests/fixtures/asilpos-gun.golden.json")) as Record<string, unknown> & { z: Record<string, unknown>; cashMoves: Record<string, unknown>[] };
const ulid = (tag: string) => `01M9${tag}`.padEnd(26, "0");
const card = (tag: string, amount: number, categoryId: number | null = 3) => ({ id: ulid(tag), amount, description: "Makine servisi", at: "2026-11-22T13:45:00.000Z", categoryId });

function quiet<T>(fn: () => T): { value: T; warned: string[] } {
  const warned: string[] = [];
  const real = console.warn;
  console.warn = (...a: unknown[]) => void warned.push(a.map(String).join(" "));
  try {
    return { value: fn(), warned };
  } finally {
    console.warn = real;
  }
}

test("gövde: alan yoksa (eski AsilPOS ya da kart harcaması yok) undefined; gelince okunur, Kasadan çıkanlar'ın planına girmez", () => {
  const old = parsePosDay(JSON.stringify(golden()), NOW);
  assert.ok(old.ok);
  assert.equal(old.data.companyCardExpenses, undefined);
  const r = parsePosDay(JSON.stringify({ ...golden(), companyCardExpenses: [card("K1", 1_250), card("K2", 40.5, null)] }), NOW);
  assert.ok(r.ok);
  assert.deepEqual(
    r.data.companyCardExpenses?.map((m) => [m.id, m.amount, m.categoryId, m.description]),
    [
      [ulid("K1"), 1_250, 3, "Makine servisi"],
      [ulid("K2"), 40.5, null, "Makine servisi"],
    ],
  );
  // Kasadan çıkanlar yalnız cashMoves'tan: kart harcaması satır olmaz
  const plan = planAsilposCashOuts(r.data.cashMoves!, []);
  assert.ok(!plan.insert.some((m) => m.id === ulid("K1")), "kart harcaması Kasadan çıkanlar'a girmez");
});

test("gövde: bozuk liste günü reddetmez; yalnız alan düşer, günlüğe yazılır", () => {
  const cases: [string, unknown][] = [
    ["dizi değil", { id: 1 }],
    ["kimlik ULID değil", [{ ...card("K1", 10), id: "kart-1" }]],
    ["sıfır tutar", [card("K1", 0)]],
    ["aynı kimlik iki kez", [card("K1", 10), card("K1", 20)]],
    ["olmayan an", [{ ...card("K1", 10), at: "2026-10-26T25:99:00.000Z" }]],
  ];
  for (const [name, value] of cases) {
    const { value: r, warned } = quiet(() => parsePosDay(JSON.stringify({ ...golden(), companyCardExpenses: value }), NOW));
    assert.ok(r.ok, `${name}: gün reddedilmez`);
    assert.equal(r.data.companyCardExpenses, undefined, `${name}: alan düşer`);
    assert.ok(r.data.cashMoves, `${name}: kasa hareketleri yerinde`);
    assert.ok(warned.some((w) => w.includes("companyCardExpenses")), `${name}: günlükte`);
  }
});

test("otomatik Kasa raporu: gün içinde çıkan AsilPOS'un nakit harcaması (kart harcaması z.cashOut'ta yok)", () => {
  const r = parsePosDay(JSON.stringify({ ...golden(), companyCardExpenses: [card("K1", 1_250)] }), NOW);
  assert.ok(r.ok);
  const without = parsePosDay(JSON.stringify(golden()), NOW);
  assert.ok(without.ok);
  const outs = { count: 0, total: 0, note: null };
  assert.deepEqual(autoValuesOf("2026-11-22", r.data.z, outs, null, ANA_PARA_BICIMI), autoValuesOf("2026-11-22", without.data.z, outs, null, ANA_PARA_BICIMI));
});

test("plan: yeni kimlik eklenir, bilinen aynıysa dokunulmaz, tutar ya da gün değişince güncellenir, listede olmayan günün kaydı kalkar", () => {
  const D = "2026-11-24";
  const moves: PosCompanyCardExpense[] = [card("K1", 100), card("K2", 50), card("K4", 70)].map((m) => ({ ...m, description: m.description }));
  const rows = [
    { id: 1, asilposId: ulid("K1"), date: D, amount: 100 },
    { id: 2, asilposId: ulid("K2"), date: D, amount: 45 },
    { id: 3, asilposId: ulid("K3"), date: D, amount: 30 },
    // Başka güne düşmüş aynı kimlik bu güne döner, silinmez; başka günün listede olmayan kaydına dokunulmaz
    { id: 4, asilposId: ulid("K4"), date: "2026-11-23", amount: 70 },
    { id: 5, asilposId: ulid("K5"), date: "2026-11-23", amount: 20 },
  ];
  const plan = planAsilposCardExpenses(D, moves, rows);
  assert.deepEqual(plan.insert, []);
  assert.deepEqual(plan.update.map((u) => [u.rowId, u.move.amount]), [[2, 50], [4, 70]]);
  assert.deepEqual(plan.remove, [3]);
  const fresh = planAsilposCardExpenses(D, [card("K9", 10)], []);
  assert.deepEqual([fresh.insert.map((m) => m.id), fresh.update, fresh.remove], [[ulid("K9")], [], []]);
  // Kuruş altı fark güncelleme sayılmaz
  assert.deepEqual(planAsilposCardExpenses(D, [card("K1", 100.004)], [rows[0]]).update, []);
});

test("kategori kararı: kategorisiz ve panelde olmayan yazılmaz; pasif yazılır (işaretli); etkin yazılır", () => {
  const cats = new Map([
    [3, { active: true }],
    [4, { active: false }],
  ]);
  assert.equal(cardCategoryDecision(null, cats), "kategorisiz");
  assert.equal(cardCategoryDecision(99, cats), "kategori-yok");
  assert.equal(cardCategoryDecision(4, cats), "pasif");
  assert.equal(cardCategoryDecision(3, cats), "yaz");
});

test("olası çift kayıt: aynı gün, kuruşta aynı tutar ve aynı kategoride elle kayıt; kasadan gelen, başka şube, başka gün işaretlenmez", () => {
  const e = (id: number, o: Partial<CardTwinEntry>): CardTwinEntry => ({ id, date: "2026-11-24", branchId: "marina", amount: 100, categoryId: 3, asilposId: null, cashOutId: null, ...o });
  const entries = [
    e(1, { asilposId: ulid("K1") }),
    e(2, {}), // elle, eşi
    e(3, { branchId: null }), // işletme geneli elle: eşi sayılır
    e(4, { branchId: "tuzla" }), // başka şube: sayılmaz
    e(5, { cashOutId: 9 }), // kasadan nakit: sayılmaz
    e(6, { date: "2026-11-25" }), // başka gün
    e(7, { categoryId: 4 }), // başka kategori
    e(8, { amount: 100.01 }), // kuruşta farklı
    e(9, { asilposId: ulid("K2"), amount: 55 }), // eşsiz kart kaydı
    e(10, { amount: 100.004 }), // kuruş altı fark: aynı
  ];
  assert.deepEqual([...cardTwinIds(entries)].sort((a, b) => a - b), [1, 2, 3, 10]);
  // Kart kaydı yoksa elle kayıtlar birbirinin eşi sayılmaz
  assert.deepEqual([...cardTwinIds([e(1, {}), e(2, {})])], []);
});

test("gün satırları: yazılan kaydın tutarı/açıklaması/kategorisi; yazılamayan, başka şubenin ve listede olmayan kayıt da görünür", () => {
  const cats = new Map([
    [3, { name: "Bakım & onarım", active: true }],
    [4, { name: "Eski kategori", active: false }],
  ]);
  const moves: PosCompanyCardExpense[] = [card("K1", 1_250), card("K2", 40, null), card("K3", 30, 99), card("K4", 20, 4), card("K5", 10)];
  const entries = [
    { id: 11, asilposId: ulid("K1"), amount: 1_250, description: "Panelde düzeltildi", categoryId: 3 },
    { id: 14, asilposId: ulid("K4"), amount: 20, description: null, categoryId: 4 },
    // Alanı taşımayan gövdeden önce yazılmış kayıt (listede yok)
    { id: 16, asilposId: ulid("K6"), amount: 7, description: "Eski", categoryId: 3 },
  ];
  const lines = cardExpenseLines(moves, entries, cats, new Set([11]), new Set([ulid("K5")]));
  assert.deepEqual(
    lines.map((l) => [l.id, l.amount, l.description, l.category, l.state, l.passive, l.twin]),
    [
      [ulid("K1"), 1_250, "Panelde düzeltildi", "Bakım & onarım", "yazildi", false, true],
      [ulid("K2"), 40, "Makine servisi", null, "kategorisiz", false, false],
      [ulid("K3"), 30, "Makine servisi", null, "kategori-yok", false, false],
      [ulid("K4"), 20, "Makine servisi", "Eski kategori", "yazildi", true, false],
      [ulid("K5"), 10, "Makine servisi", "Bakım & onarım", "baska-sube", false, false],
      [ulid("K6"), 7, "Eski", "Bakım & onarım", "yazildi", false, false],
    ],
  );
  // Liste yok (alan gelmedi ya da eski gün): yalnız kayıtlar
  assert.deepEqual(cardExpenseLines(undefined, entries.slice(0, 1), cats, new Set()).map((l) => l.id), [ulid("K1")]);
  assert.deepEqual(cardExpenseLines(undefined, [], cats, new Set()), []);
});

test("gün görünümü ve e-posta bölümü: kasa hareketlerinden ayrı, toplam, yazılamayanlar ve durum metni", () => {
  const cats = new Map([
    [3, { name: "Bakım & onarım", active: true }],
    [4, { name: "Eski kategori", active: false }],
  ]);
  const lines = cardExpenseLines(
    [card("K1", 1_250), card("K2", 40.5, null), card("K4", 20, 4)],
    [
      { id: 11, asilposId: ulid("K1"), amount: 1_250, description: "Makine servisi", categoryId: 3 },
      { id: 14, asilposId: ulid("K4"), amount: 20, description: "Limon", categoryId: 4 },
    ],
    cats,
    new Set([11]),
  );
  const sec = companyCardSection(lines, ANA_PARA_BICIMI);
  assert.ok(sec, "bölüm var");
  assert.equal(sec.title, "Şirket kartı (AsilPOS)");
  // money() tutar ile ₺ arasına bölünmez boşluk koyar
  const text = sec.rows.map(([a, b]) => `${a} = ${b}`.replace(/\u00a0/g, " ")).join("\n");
  assert.match(text, /^Şirket kartıyla ödenen = 3 · 1\.310,50 ₺ · kasadan nakit düşmez/m);
  assert.match(text, /^Aylık harcamalar'a yazılamayan = 1 · 40,50 ₺$/m);
  assert.match(text, /^Makine servisi · Bakım & onarım = 1\.250 ₺ · Aylık harcamalar'da · aynı gün aynı tutarda elle girilmiş kayıt var, iki kez sayılmış olabilir$/m);
  assert.match(text, /^Makine servisi · kategorisiz = 40,50 ₺ · yazılamadı: kategorisiz$/m);
  assert.match(text, /^Limon · Eski kategori = 20 ₺ · Aylık harcamalar'da · kategori pasif, düzeltin$/m);
  assert.equal(companyCardSection([], ANA_PARA_BICIMI), null, "kart harcaması yoksa bölüm yok");
  // Çok satırda fazlası tek satır
  const many = Array.from({ length: CARD_LINES_MAX + 3 }, (_, k) => ({ ...lines[0], id: ulid(`M${k}`) }));
  const big = companyCardSection(many, ANA_PARA_BICIMI)!;
  assert.equal(big.rows.at(-1)?.[1], "3 harcama daha (Aylık harcamalar'da)");
  assert.equal(big.rows.length, 1 + CARD_LINES_MAX + 1);

  // Ayrıntıda kasa hareketlerinin hemen ardından; kasa hareketleri bölümü kartı saymaz
  const day = parsePosDay(JSON.stringify({ ...golden(), companyCardExpenses: [card("K1", 1_250)] }), NOW);
  assert.ok(day.ok);
  const detail = asilposDayDetail({ ...day.data, companyCard: lines }, ANA_PARA_BICIMI);
  const titles = detail.sections.map((x) => x.title);
  const at = titles.indexOf("Şirket kartı (AsilPOS)");
  assert.ok(at > 0 && titles[at - 1] === "Kasa hareketleri (AsilPOS)", titles.join(", "));
  const without = asilposDayDetail(day.data, ANA_PARA_BICIMI);
  assert.deepEqual(
    without.sections.find((x) => x.title === "Kasa hareketleri (AsilPOS)"),
    detail.sections.find((x) => x.title === "Kasa hareketleri (AsilPOS)"),
    "kasa hareketleri kart harcamasından etkilenmez",
  );
  assert.ok(!without.sections.some((x) => x.title === "Şirket kartı (AsilPOS)"));
});

test("Aylık harcamalar uyarısı: yazılmamış kart harcamaları neden neden; yazılmış ya da başka şubeye yazılmış olan sayılmaz", () => {
  const cats = new Map([
    [3, { active: true }],
    [4, { active: false }],
  ]);
  const days = [
    { date: "2026-12-05", branchId: "tuzla", moves: [card("A1", 100, 3), card("A2", 40.5, null), card("A3", 12, 99)] },
    { date: "2026-12-02", branchId: "marina", moves: [card("B1", 30, 3), card("B2", 7, 4)] },
  ];
  // A1 Tuzla'ya, B2 başka bir şubeye yazılmış: ikisi de eksik değil
  const out = unwrittenCardExpenses(days, new Set([ulid("A1"), ulid("B2")]), cats);
  assert.deepEqual(
    out.map((x) => [x.date, x.branchId, x.id, x.amount, x.reason]),
    [
      ["2026-12-02", "marina", ulid("B1"), 30, "yazilmadi"],
      ["2026-12-05", "tuzla", ulid("A2"), 40.5, "kategorisiz"],
      ["2026-12-05", "tuzla", ulid("A3"), 12, "kategori-yok"],
    ],
  );
  assert.equal(out[1].description, "Makine servisi");
  assert.deepEqual(unwrittenCardExpenses([], new Set(), cats), []);
  assert.deepEqual(unwrittenCardExpenses(days, new Set(days.flatMap((d) => d.moves.map((m) => m.id))), cats), [], "hepsi yazılmış: uyarı yok");
  assert.deepEqual(out.map((x) => unwrittenCardReasonText(x.reason)), ["gün yeniden gönderilince yazılır", "kategorisiz", "kategorisi panelde yok"]);
  assert.deepEqual(out.map((x) => unwrittenCardReasonText(x.reason, "en")), ["goes in when the day is sent again", "no category", "its category isn’t in the panel"]);
});

test("Aylık harcamalar uyarısı: sayfada yükleyiciyle, uyarı metni ve toplamlara dokunmaz", () => {
  const page = read("src/app/panel/harcamalar/page.tsx");
  assert.match(
    page,
    /loadUnwrittenCardExpenses\(getDb\(\), month, branchView \? \[branchView\] : branchRows\.filter\(anaParaSubesi\)\.map\(\(b\) => b\.id\)\)/,
    "şube seçiliyken yalnız o şube; Tümü'de yalnız Türk lirası şubeleri",
  );
  const ui = read("src/app/panel/harcamalar/monthly-expenses.tsx");
  assert.match(ui, /Aylık harcamalar'a yazılmadı/);
  assert.match(ui, /Kasada kategori seçilip gün yeniden gönderilince yazılır/);
  // Uyarının tutarı ayın toplamlarına girmez: toplamlar yalnız kategorilerden
  assert.match(ui, /const total = categories\.reduce\(\(a, c\) => a \+ c\.monthTotal, 0\);/);
  assert.doesNotMatch(ui, /cardMissing[^\n]*monthTotal|monthTotal[^\n]*cardMissing/);
  const server = read("src/server/asilpos/card-expenses.ts");
  assert.match(server, /isAsilposDay\(r\.date, switchDayFor\(switchDays, r\.branchId\)\)/, "yalnız sayılan AsilPOS günü");
});
