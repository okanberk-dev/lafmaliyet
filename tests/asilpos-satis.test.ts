// AsilPOS satışlarının aylık maliyet modeline girmesi (docs/ASILPOS.md › Günlük satış; denetim B08, E-08): her gün tek
// kaynak (geçiş ayında ModPOS listesi kendi son gününe kadar, AsilPOS ondan sonra; sonraki aylarda yalnız AsilPOS), geçiş
// günü yokken hiçbir şey değişmez, AsilPOS ay toplamları modelde ModPOS satırları gibi sayılır (Tutarlılık, Ürünler,
// Analiz, Genel bakış, Gelir-gider'in karaoke KDV payı), Satışlar'ın bandı ve uyarıları, ModPOS listesi yükleme kuralı.
// Veritabanı tarafı (veri kümesi, sonradan eşleştirme, tahmin, silme engeli) tests/asilpos-satis-db.test.ts'te.
// Çalıştırma: npx tsx --test tests/asilpos-satis.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { createModel } from "../src/lib/calc/engine";
import type { Dataset, SalesLine } from "../src/lib/calc/types";
import {
  commonListCuts,
  commonListText,
  dayRangeTR,
  asilposMonthNotes,
  heldText,
  asilposMonthStatus,
  asilposSalesCountFrom,
  mergeSalesSources,
  modposImportRule,
  modposOverZText,
  modposThroughOf,
  otherBranchLists,
  type AsilposMonthLine,
  type OtherBranchList,
} from "../src/lib/asilpos/sales";
import { asilposCountFrom, asilposSalesFrom, modposListCounts, monthSource } from "../src/lib/asilpos/switch";
import { LEGACY_POS_BRANCH_ID as ASILPOS_BRANCH_ID, switchDayFor } from "../src/lib/pos/tills";
import { addDays, dayAblativeTR, monthEnd, shiftMonth } from "../src/lib/reminders";
import { readCoverage } from "../src/lib/sales-coverage";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
/** dayMonthTR'nin bölünmez boşluğu düz boşluğa, aralığın sözcük birleştiricisi atılır (metin karşılaştırması okunur kalsın) */
const plain = (s: string) => s.replace(/\u00a0/g, " ").replace(/\u2060/g, "");

/** ModPOS listesinin satırı; şubesi verilmezse AsilPOS'un şubesinin (Marina) listesi (21 Kasım kararı) */
const line = (o: Partial<SalesLine> & Pick<SalesLine, "id" | "month" | "posName">): SalesLine => ({ qty: 1, revenue: 100, productId: null, isService: false, note: null, branchId: "marina", ...o });
const laf = (o: Partial<AsilposMonthLine> & Pick<AsilposMonthLine, "month" | "posName">): AsilposMonthLine => ({ productId: null, isService: false, qty: 1, revenue: 100, days: 1, ...o });

test("geçiş günü: ayın AsilPOS'u hangi günden sayılır, eski kasa ürün listesi sayılır mı", () => {
  const S = "2026-11-10";
  assert.equal(asilposSalesFrom("2026-10", S, null), null, "geçişten önceki ay: AsilPOS sayılmaz");
  assert.equal(asilposSalesFrom("2026-11", S, null), S, "geçiş ayı, liste yok: geçiş gününden");
  assert.equal(asilposSalesFrom("2026-11", S, "2026-11-09"), S, "liste geçiş gününden önceki güne kadar");
  assert.equal(asilposSalesFrom("2026-11", S, "2026-11-04"), S, "liste kısa: AsilPOS yine geçiş gününden (aradaki günler eksik)");
  assert.equal(asilposSalesFrom("2026-11", S, "2026-11-20"), "2026-11-21", "liste geçiş gününü aşıyor: kapsadığı günler AsilPOS'tan sayılmaz");
  assert.equal(asilposSalesFrom("2026-11", S, "2026-11-30"), null, "ayın tamamının listesi: AsilPOS o ay sayılmaz");
  assert.equal(asilposSalesFrom("2026-12", S, "2026-12-31"), "2026-12-01", "sonraki ay: liste ne olursa olsun ayın 1'inden");
  assert.equal(asilposSalesFrom("2026-11", null, null), null, "geçiş günü yok");
  assert.equal(asilposSalesFrom("2026-12", "2026-12-01", "2026-12-15"), "2026-12-01", "ayın 1'i: ay bütünüyle AsilPOS");
  assert.deepEqual(["2026-10", "2026-11", "2026-12"].map((m) => modposListCounts(m, S)), [true, true, false]);
  assert.deepEqual(["2026-11", "2026-12"].map((m) => modposListCounts(m, "2026-12-01")), [true, false]);
  assert.equal(modposListCounts("2027-05", null), true);
  // Bütün aylar için tek alt sınır
  assert.equal(asilposCountFrom(null, null), null);
  assert.equal(asilposCountFrom(S, null), S);
  assert.equal(asilposCountFrom(S, "2026-11-20"), "2026-11-21");
  assert.equal(asilposCountFrom(S, "2026-11-30"), "2026-12-01");
  assert.equal(asilposCountFrom("2026-12-01", "2026-12-31"), "2026-12-01");
  // Listenin son günü: kapsam kaydı, yoksa ayın sonu; tek sınır yalnız geçiş ayının listesine bakar
  assert.equal(modposThroughOf("2026-11", { "2026-11": "2026-11-09" }), "2026-11-09");
  assert.equal(modposThroughOf("2026-11", {}), "2026-11-30");
  const lines = [line({ id: 1, month: "2026-11", posName: "LATTE" })];
  assert.equal(asilposSalesCountFrom(S, lines, {}, "marina"), "2026-12-01", "kayıtsız liste ayın tamamı");
  assert.equal(asilposSalesCountFrom(S, lines, { "2026-11": "2026-11-09" }, "marina"), S);
  assert.equal(asilposSalesCountFrom(S, [], {}, "marina"), S, "liste yok");
  assert.equal(asilposSalesCountFrom(null, lines, {}, "marina"), null);
});

test("AsilPOS'un sayıldığı ilk gün Marina'nın kendi kapsam kaydından: Tuzla'nın aynı aya 27 Kasım'a kadar yüklediği liste ve Aralık'ta yüklediği ayın tamamı kaydırmaz", () => {
  const G = "2026-11-22";
  const lines = [line({ id: 1, month: "2026-11", posName: "LATTE" }), line({ id: 2, month: "2026-11", posName: "TUZLA LATTE", branchId: "tuzla" })];
  // Ortak kayıt (sales.coverage) ayın tek, şubesiz kaydıdır: son yükleyenin günü. Onu okuyan sınır Tuzla'nın yüklemesiyle
  // kayardı: 27 Kasım'a kadar liste Marina'nın 22–27 Kasım AsilPOS günlerini, Aralık'taki ayın tamamı bütün Kasım'ı düşürürdü
  assert.equal(asilposSalesCountFrom(G, lines, { "2026-11": "2026-11-27" }, "marina"), "2026-11-28");
  assert.equal(asilposSalesCountFrom(G, lines, {}, "marina"), "2026-12-01");
  const marina = (shared: unknown, perBranch: unknown) => readCoverage(shared, perBranch, ASILPOS_BRANCH_ID);
  const cases: [string, Record<string, string>][] = [
    ["Marina 21 Kasım'a kadar yükledi", marina({ "2026-11": "2026-11-21" }, { marina: { "2026-11": "2026-11-21" } })],
    ["Tuzla aynı aya 27 Kasım'a kadar yükledi", marina({ "2026-11": "2026-11-27" }, { marina: { "2026-11": "2026-11-21" }, tuzla: { "2026-11": "2026-11-27" } })],
    ["Tuzla Aralık'ta Kasım'ın tamamını yükledi", marina({}, { marina: { "2026-11": "2026-11-21" }, tuzla: { "2026-11": null } })],
    ["şube kaydından önce yüklenen liste: ortak kayıt", marina({ "2026-11": "2026-11-21" }, {})],
  ];
  for (const [name, coverage] of cases) {
    assert.equal(asilposSalesCountFrom(G, lines, coverage, "marina"), G, name);
    // Satışlar'ın bandı: ModPOS 1–21 Kasım, AsilPOS 22 Kasım'dan; çakışma yok, 22–27 Kasım sayılır
    const st = asilposMonthStatus({
      month: "2026-11",
      switchDay: G,
      today: "2026-11-28",
      modpos: { lines: 1, revenue: 100, through: modposThroughOf("2026-11", coverage) },
      asilpos: { days: 6, last: "2026-11-27" },
    });
    assert.deepEqual([st?.from, st?.modpos?.through, st?.overlap], [G, "2026-11-21", null], name);
  }
  // Marina'nın kendi kaydı ayın tamamıysa (null) ortak kayıt yok sayılır: liste ayın tamamı, AsilPOS Aralık'tan
  assert.equal(asilposSalesCountFrom(G, lines, marina({ "2026-11": "2026-11-21" }, { marina: { "2026-11": null } }), "marina"), "2026-12-01");
});

test("her gün tek kaynak: rastgele geçiş günü ve liste kapsamında hiçbir gün iki kaynaktan sayılmaz; tam listede her gün bir kaynakta", () => {
  // Basit, tekrarlanabilir sözde rastgele
  let seed = 20261027;
  const rnd = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  for (let i = 0; i < 400; i++) {
    const S = addDays("2026-10-01", rnd(200));
    const sm = S.slice(0, 7);
    // Geçiş ayına liste: yok, geçiş gününden önceki güne kadar, daha kısa, geçiş gününü aşan ya da ayın tamamı (kayıtsız)
    const kind = rnd(5);
    const first = `${sm}-01`;
    const dim = Number(monthEnd(first).slice(8));
    const hasList = kind !== 0 && S !== first;
    const coverage: Record<string, string> = {};
    if (kind === 1) coverage[sm] = addDays(S, -1);
    if (kind === 2) coverage[sm] = addDays(first, rnd(Math.max(1, Number(S.slice(8)) - 1)));
    if (kind === 3) coverage[sm] = addDays(S, rnd(dim - Number(S.slice(8)) + 1));
    const lines = hasList ? [line({ id: 1, month: sm, posName: "X" })] : [];
    const countFrom = asilposSalesCountFrom(S, lines, coverage, "marina")!;
    for (let m = shiftMonth(sm, -1); m <= shiftMonth(sm, 2); m = shiftMonth(m, 1)) {
      const through = modposThroughOf(m, coverage);
      const listHere = m < sm || (m === sm && hasList);
      for (let d = `${m}-01`; d.startsWith(m); d = addDays(d, 1)) {
        const modpos = listHere && modposListCounts(m, S) && (m < sm || d <= through);
        const asilpos = d >= countFrom;
        // Ayın kendi kuralı tek sınırla aynı
        const from = asilposSalesFrom(m, S, m === sm && hasList ? through : null);
        assert.equal(asilpos, from !== null && d >= from, `${S} ${d}: ay kuralı ↔ tek sınır`);
        assert.ok(!(modpos && asilpos), `${S} ${JSON.stringify(coverage)} ${d}: iki kaynak`);
        // Liste geçiş gününden önceki güne kadarsa (içe aktarmanın yazdığı) her gün bir kaynakta
        if (kind === 1 || (kind === 0 && S === first)) assert.ok(modpos || asilpos || m < sm, `${S} ${d}: kaynaksız gün`);
        // Geçiş gününden önceki gün hiçbir zaman AsilPOS'tan sayılmaz (deneme)
        if (d < S) assert.equal(asilpos, false);
      }
    }
  }
});

test("birleştirme: geçiş günü yoksa girdi aynen döner (aynı satırlar, aynı sıra, aynı kapsam)", () => {
  const lines = [line({ id: 7, month: "2026-11", posName: "LATTE" }), line({ id: 3, month: "2026-12", posName: "MOCHA" })];
  const coverage = { "2026-12": "2026-12-15" };
  const r = mergeSalesSources({ switchDays: {}, salesLines: lines, coverage, asilposLines: [laf({ month: "2026-12", posName: "X" })], asilposDays: [{ month: "2026-12", days: 3, last: "2026-12-03" }] });
  assert.equal(r.salesLines, lines, "aynı dizi");
  assert.deepEqual(r.coverage, coverage);
  assert.notEqual(r.coverage, coverage, "kopya: çağıranın kaydı değişmez");
});

test("birleştirme: geçiş ayında liste + AsilPOS, sonraki ayda yalnız AsilPOS; AsilPOS satırları eksi kimlikli, salt okunur işaretli, sıralı", () => {
  const S = "2026-11-10";
  const lines = [
    line({ id: 1, month: "2026-10", posName: "EKİM" }),
    line({ id: 2, month: "2026-11", posName: "KASIM MODPOS" }),
    line({ id: 3, month: "2026-12", posName: "ARALIK MODPOS (sayılmaz)" }),
  ];
  const r = mergeSalesSources({
    switchDays: { marina: S },
    salesLines: lines,
    coverage: { "2026-11": "2026-11-09", "2026-12": "2026-12-05" },
    asilposLines: [
      laf({ month: "2026-12", posName: "LATTE", revenue: 500, productId: 4, days: 3 }),
      laf({ month: "2026-11", posName: "MOCHA", revenue: 200, productId: 5 }),
      laf({ month: "2026-11", posName: "LATTE", revenue: 900, productId: 4, days: 12 }),
      laf({ month: "2026-11", posName: "KARAOKE", revenue: 900, isService: true }),
      laf({ month: "2026-10", posName: "DENEME (sayılmaz)" }),
    ],
    asilposDays: [
      { month: "2026-11", days: 21, last: "2026-11-30" },
      { month: "2026-12", days: 3, last: "2026-12-03" },
    ],
  });
  assert.deepEqual(
    r.salesLines.map((l) => [l.id, l.month, l.posName, l.asilpos?.days ?? null]),
    [
      [1, "2026-10", "EKİM", null],
      [2, "2026-11", "KASIM MODPOS", null],
      // Ay, ciro (çoktan aza), ad: eşit cirolu iki satır adına göre
      [-1, "2026-11", "KARAOKE", 1],
      [-2, "2026-11", "LATTE", 12],
      [-3, "2026-11", "MOCHA", 1],
      [-4, "2026-12", "LATTE", 3],
    ],
  );
  const karaoke = r.salesLines.find((l) => l.posName === "KARAOKE")!;
  assert.deepEqual([karaoke.isService, karaoke.productId, karaoke.note], [true, null, null]);
  // Kapsam: Kasım'da AsilPOS ayın sonuna kadar geldi (kayıt yok: ayın tamamı); Aralık'ta son AsilPOS günü, ModPOS'un
  // sayılmayan kaydı düşer
  assert.deepEqual(r.coverage, { "2026-12": "2026-12-03" });
  // Geçiş ayına henüz AsilPOS günü gelmediyse listenin kaydı kalır
  const early = mergeSalesSources({ switchDays: { marina: S }, salesLines: lines, coverage: { "2026-11": "2026-11-09" }, asilposLines: [], asilposDays: [] });
  assert.deepEqual(early.coverage, { "2026-11": "2026-11-09" });
  assert.deepEqual(early.salesLines.map((l) => l.id), [1, 2]);
});

test("birleştirme: geçiş günü yalnız Marina'nın listesini düşürür; Tuzla'nın eski kasa ürün listesi her ay sayılır (21 Kasım kararı)", () => {
  const S = "2026-11-10";
  const lines = [
    line({ id: 1, month: "2026-12", posName: "ARALIK MARINA (sayılmaz)", branchId: "marina" }),
    line({ id: 2, month: "2026-12", posName: "ARALIK TUZLA", branchId: "tuzla" }),
    { ...line({ id: 3, month: "2026-12", posName: "ŞUBESİZ (Tuzla'nın)" }), branchId: undefined },
    line({ id: 4, month: "2026-11", posName: "KASIM TUZLA", branchId: "tuzla" }),
  ];
  const r = mergeSalesSources({
    switchDays: { marina: S },
    salesLines: lines,
    coverage: {},
    asilposLines: [laf({ month: "2026-12", posName: "LATTE", revenue: 500, productId: 4, days: 3 })],
    asilposDays: [{ month: "2026-12", days: 3, last: "2026-12-03" }],
  });
  assert.deepEqual(
    r.salesLines.map((l) => [l.id, l.posName]),
    [
      [2, "ARALIK TUZLA"],
      [3, "ŞUBESİZ (Tuzla'nın)"],
      [4, "KASIM TUZLA"],
      [-1, "LATTE"],
    ],
  );
  // AsilPOS'un sayıldığı ilk gün yalnız Marina'nın geçiş ayı listesine bakar: Tuzla'nın (şubesiz de) Kasım listesi AsilPOS'u kesmez
  assert.equal(asilposSalesCountFrom(S, [line({ id: 4, month: "2026-11", posName: "KASIM TUZLA", branchId: "tuzla" })], { "2026-11": "2026-11-30" }, "marina"), S);
  assert.equal(asilposSalesCountFrom(S, [{ ...line({ id: 6, month: "2026-11", posName: "KASIM ŞUBESİZ" }), branchId: undefined }], { "2026-11": "2026-11-30" }, "marina"), S);
  assert.equal(asilposSalesCountFrom(S, [line({ id: 5, month: "2026-11", posName: "KASIM MARINA", branchId: "marina" })], { "2026-11": "2026-11-12" }, "marina"), "2026-11-13");
  // Tuzla'nın listesinin kuralı Tuzla'nın geçiş günüyle (yok): Aralık listesi yüklenir, Marina'nınki reddedilir
  assert.deepEqual(modposImportRule("2026-12", switchDayFor({ marina: S }, "tuzla"), "2027-01-05"), { ok: true, through: null });
  assert.deepEqual(modposImportRule("2026-12", switchDayFor({ marina: S }, null), "2027-01-05"), { ok: true, through: null });
  assert.equal(modposImportRule("2026-12", switchDayFor({ marina: S }, "marina"), "2027-01-05").ok, false);
});

test("Tümü'nün ortak dönemi: eski kasada kalan şubenin listeleri ve kasa raporları, en kısa liste (bulgu 62)", () => {
  const S = "2026-11-21";
  const coverage: Record<string, Record<string, string>> = { tuzla: { "2026-12": "2026-12-15" } };
  const others = otherBranchLists({
    switchDays: { marina: S },
    salesLines: [
      { month: "2026-10", branchId: "tuzla" }, // geçiş ayından önce: bakılmaz
      { month: "2026-11", branchId: undefined }, // şubesiz satır Tuzla'nın
      { month: "2026-12", branchId: "tuzla" },
      { month: "2026-12", branchId: "marina" }, // AsilPOS'un şubesi: bakılmaz
    ],
    reportDays: [
      { branchId: "tuzla", date: "2026-12-03" },
      { branchId: "tuzla", date: "2027-01-02" }, // Ocak: rapor var, liste yok
      { branchId: "marina", date: "2027-01-02" },
    ],
    coverageOf: (b) => coverage[b] ?? {},
  });
  assert.deepEqual(others, [
    { branchId: "tuzla", month: "2026-11", through: "2026-11-30" },
    { branchId: "tuzla", month: "2026-12", through: "2026-12-15" },
    { branchId: "tuzla", month: "2027-01", through: null },
  ]);
  assert.deepEqual(otherBranchLists({ switchDays: {}, salesLines: [{ month: "2026-12", branchId: "tuzla" }], reportDays: [], coverageOf: () => ({}) }), [], "geçiş günü yokken ortak dönem yok");
  // Ayın en kısa listesi kesilir; listesi olmayan şube en kısasıdır; ayın sonuna kadar olan liste kesmez
  const three: OtherBranchList[] = [...others, { branchId: "kadikoy", month: "2026-12", through: "2026-12-09" }, { branchId: "kadikoy", month: "2027-01", through: "2027-01-05" }];
  assert.deepEqual(commonListCuts(three), [
    { month: "2026-12", branchId: "kadikoy", through: "2026-12-09", after: "2026-12-09" },
    { month: "2027-01", branchId: "tuzla", through: null, after: "2026-12-31" },
  ]);
  // Metin kısaltan şubeyi adıyla söyler
  assert.equal(plain(commonListText("2026-12", "Tuzla", "2026-12-15")), "Tuzla'nın satış listesinin son günü 15 Aralık: öteki şubelerin satışı da o güne kadar sayılır.");
  assert.equal(plain(commonListText("2027-01", "Tuzla", null)), "Tuzla'nın Ocak 2027 satış listesi yok: öteki şubelerin bu ayki satışı da sayılmaz (şubeyi seçince görünür).");
});

test("birleştirme: Tümü'de Tuzla'nın yarım listesi ve Marina'nın AsilPOS günleri birlikte; dönem en kısa listeyle biter (bulgu 62)", () => {
  const S = "2026-11-21";
  const lines = [line({ id: 1, month: "2026-12", posName: "ARALIK TUZLA", branchId: "tuzla" }), line({ id: 2, month: "2027-01", posName: "OCAK MARINA (sayılmaz)", branchId: "marina" })];
  // AsilPOS satırları okuyucuda ortak döneme kesilmiş gelir (commonListCuts): Aralık 1-15
  const input = {
    switchDays: { marina: S },
    salesLines: lines,
    coverage: { "2026-12": "2026-12-15" },
    asilposLines: [laf({ month: "2026-12", posName: "LATTE", revenue: 1_500, days: 15 }), laf({ month: "2027-01", posName: "LATTE", revenue: 500, days: 5 })],
    asilposDays: [
      { month: "2026-12", days: 15, last: "2026-12-15" },
      { month: "2027-01", days: 5, last: "2027-01-05" },
    ],
  };
  // Önceden: Aralık'ın dönemi Marina'nın son AsilPOS günüydü, Tuzla'nın kaydı düşüyordu (ayın tamamı sayılırdı)
  const before = mergeSalesSources({ ...input, asilposDays: [{ month: "2026-12", days: 24, last: "2026-12-24" }, input.asilposDays[1]] });
  assert.equal(before.coverage["2026-12"], "2026-12-24", "others yokken (şube görünümü) eski kural");
  assert.deepEqual(before.short, {});

  const others: OtherBranchList[] = [
    { branchId: "tuzla", month: "2026-12", through: "2026-12-15" },
    { branchId: "tuzla", month: "2027-01", through: null },
  ];
  const r = mergeSalesSources({ ...input, others });
  assert.deepEqual(r.coverage, { "2026-12": "2026-12-15" }, "Aralık Tuzla'nın listesinin son günüyle; Ocak'ta ortak dönem yok");
  assert.deepEqual(r.short, { "2026-12": { branchId: "tuzla", through: "2026-12-15" }, "2027-01": { branchId: "tuzla", through: null } });
  assert.deepEqual(
    r.salesLines.map((l) => [l.month, l.posName]),
    [
      ["2026-12", "ARALIK TUZLA"],
      ["2026-12", "LATTE"],
    ],
    "Ocak'ın satırları Tümü'de sayılmaz (Tuzla'nın listesi yok)",
  );
  // Marina'nın AsilPOS'u Tuzla'nın listesinden önce bitiyorsa dönem onunla biter, kısaltan şube yazılmaz
  const lag = mergeSalesSources({ ...input, asilposDays: [{ month: "2026-12", days: 10, last: "2026-12-10" }], asilposLines: [input.asilposLines[0]], others: [others[0]] });
  assert.deepEqual(lag.coverage, { "2026-12": "2026-12-10" });
  assert.deepEqual(lag.short, {});
  // Aralık'a henüz AsilPOS günü gelmediyse Tuzla'nın yarım listesinin kaydı kalır (önceden düşüyor, liste ayın tamamı sayılıyordu)
  const early = mergeSalesSources({ ...input, coverage: {}, asilposLines: [], asilposDays: [], others: [others[0]] });
  assert.deepEqual(early.coverage, { "2026-12": "2026-12-15" });
  assert.deepEqual(early.short, { "2026-12": { branchId: "tuzla", through: "2026-12-15" } });
});

test("model: yalnız AsilPOS olan ayda satır, reçeteye göre tüketim ve karaoke payı (KDV %20) eski kasa ürün listesindekiyle aynı", () => {
  const data: SeedData = JSON.parse(read("tests/fixtures/baslangic/veri.json"));
  const base: Dataset = { ...datasetFromSeed(data), currentMonth: "2026-11" };
  const sept = base.salesLines.filter((l) => l.month === "2026-09");
  // Kasım AsilPOS'tan: Eylül'ün satırları AsilPOS ay toplamı olarak; aynı aya yüklenmiş eski bir ModPOS listesi sayılmaz
  const r = mergeSalesSources({
    switchDays: { marina: "2026-11-01" },
    salesLines: [...base.salesLines, line({ id: 9999, month: "2026-11", posName: "ESKİ MODPOS", revenue: 1_000_000, productId: sept[0].productId })],
    coverage: {},
    asilposLines: sept.map((l) => laf({ month: "2026-11", posName: l.posName, productId: l.productId, isService: l.isService, qty: l.qty, revenue: l.revenue, days: 30 })),
    asilposDays: [{ month: "2026-11", days: 30, last: "2026-11-30" }],
  });
  const ds: Dataset = {
    ...base,
    salesLines: r.salesLines,
    months: [...base.months, { month: "2026-11", openDays: 30, posRevenue: 429_698, discounts: 0, offRevenue: 0, cardShare: null, note: null }],
  };
  const model = createModel(ds);
  const nov = model.monthSales("2026-11");
  const sep = model.monthSales("2026-09");
  assert.ok(nov.lines.length > 0 && nov.lines.every((l) => l.line.asilpos), "satırlar AsilPOS'tan");
  assert.equal(nov.lines.length, sep.lines.length);
  assert.equal(Math.round(nov.revenue), Math.round(sep.revenue), "Eski kasa ürün listesi iki kez sayılmaz");
  assert.ok(model.salesMonths.includes("2026-11"));
  assert.deepEqual([...model.ingredientUsage("2026-11")].sort(), [...model.ingredientUsage("2026-09")].sort(), "reçeteye göre tüketim");
  assert.ok(model.ingredientUsage("2026-11").size > 0);
  assert.equal(nov.serviceRevenue, 2050, "karaoke satırları hizmet");
  // Gelir-gider'in KDV hariç cirosu: karaoke payı hizmet oranıyla (%20), kalanı satış KDV'siyle (%10)
  const pos = model.posNet("2026-11")!;
  assert.equal(pos.byDay, false);
  assert.ok(Math.abs(pos.vat - (((429_698 - 2050) * 0.1) / 1.1 + (2050 * 0.2) / 1.2)) < 0.005, `KDV ${pos.vat}`);
  assert.ok(pos.vat > (429_698 * 0.1) / 1.1, "karaoke payı %20'yle");
});

test("Satışlar bandı: geçiş ayı, eksik günler, sayılmayan AsilPOS günleri, sayılmayan liste, liste ↔ Z farkı", () => {
  const S = "2026-11-10";
  const st = (o: Partial<Parameters<typeof asilposMonthStatus>[0]> = {}) =>
    asilposMonthStatus({ month: "2026-11", switchDay: S, today: "2026-11-20", modpos: null, asilpos: { days: 10, last: "2026-11-19" }, modposZ: null, ...o })!;
  assert.equal(asilposMonthStatus({ month: "2026-10", switchDay: S, today: "2026-11-20", modpos: null, asilpos: null }), null, "geçişten önceki ay");
  // Liste geçiş gününden önceki güne kadar: yalnız bilgi
  const ok = st({ modpos: { lines: 80, revenue: 100_000, through: "2026-11-09" }, modposZ: 98_000 });
  assert.deepEqual([ok.source, ok.from, ok.gap, ok.overlap, ok.modpos?.counted], ["gecis", S, null, null, true]);
  const okNotes = asilposMonthNotes(ok, S);
  assert.equal(plain(okNotes.info), "Kasım geçiş ayı: eski kasa ürün listesi 1–9 Kasım, AsilPOS 10 Kasım'dan itibaren (10 gün geldi, son gün 19 Kasım).");
  assert.deepEqual(okNotes.warnings, []);
  // Liste kısa: aradaki günler hiçbir kaynakta yok
  const short = st({ modpos: { lines: 30, revenue: 40_000, through: "2026-11-04" } });
  assert.deepEqual(short.gap, { from: "2026-11-05", to: "2026-11-09" });
  assert.deepEqual(asilposMonthNotes(short, S).warnings.map(plain), [
    "5–9 Kasım satışı hiçbir kaynakta yok: eski kasa ürün listesi 4 Kasım gününe kadar, AsilPOS 10 Kasım'dan itibaren.",
  ]);
  // Liste yok: geçiş günü geldiyse 1-9 Kasım eksik; gelmediyse ayın ModPOS kısmı sürüyor, uyarı yok
  const none = st();
  assert.deepEqual(none.gap, { from: "2026-11-01", to: "2026-11-09" });
  assert.deepEqual(asilposMonthNotes(none, S).warnings.map(plain), ["1–9 Kasım eski kasa satışı yüklenmedi: AsilPOS 10 Kasım'dan itibaren sayılıyor."]);
  assert.equal(st({ today: "2026-11-05", asilpos: null }).gap, null);
  // Liste geçiş gününü aşıyor (geçiş günü sonradan seçildi): AsilPOS'un o günleri sayılmaz
  const over = st({ modpos: { lines: 90, revenue: 150_000, through: "2026-11-20" } });
  assert.deepEqual([over.from, over.overlap], ["2026-11-21", { from: S, to: "2026-11-20" }]);
  assert.deepEqual(asilposMonthNotes(over, S).warnings.map(plain), [
    "Kasım listesi 20 Kasım gününe kadar: AsilPOS'un 10–20 Kasım günleri aynı satışları iki kez saymamak için sayılmıyor.",
  ]);
  const whole = st({ modpos: { lines: 120, revenue: 300_000, through: "2026-11-30" } });
  assert.equal(whole.from, null, "ayın tamamının listesi: AsilPOS o ay sayılmaz");
  assert.match(plain(asilposMonthNotes(whole, S).warnings[0]), /^Kasım listesi ayın tamamını kapsıyor: AsilPOS'un 10–30 Kasım günleri/);
  // Liste toplamı listenin günlerinin Z toplamını %5'ten fazla aşıyor
  const big = st({ modpos: { lines: 80, revenue: 120_000, through: "2026-11-09" }, modposZ: 100_000 });
  assert.deepEqual(asilposMonthNotes(big, S).warnings.map(plain), [
    "Eski kasa ürün listesinin toplamı (120.000 ₺) 1–9 Kasım kasa raporlarının Z toplamından (100.000 ₺) %20 fazla: liste sonraki günlerin satışını da içeriyor olabilir, o günler AsilPOS'tan da sayılır.",
  ]);
  assert.equal(modposOverZText(105_000, 100_000, "2026-11-01", "2026-11-09"), null, "%5'e kadar olağan (liste indirimden önce)");
  assert.equal(modposOverZText(105_001, null, "2026-11-01", "2026-11-09"), null, "Z yok");
  // AsilPOS ayı: yüklü ModPOS listesi sayılmaz
  const dec = asilposMonthStatus({ month: "2026-12", switchDay: S, today: "2026-12-04", modpos: { lines: 84, revenue: 1, through: "2026-12-31" }, asilpos: { days: 3, last: "2026-12-03" } })!;
  assert.deepEqual([dec.source, dec.from, dec.modpos?.counted, dec.gap, dec.overlap], ["asilpos", "2026-12-01", false, null, null]);
  const decNotes = asilposMonthNotes(dec, S);
  assert.equal(plain(decNotes.info), "Aralık AsilPOS'tan geliyor: satışlar her gün sonunda kendiliğinden gelir (3 gün geldi, son gün 3 Aralık). Eski kasa ürün listesi yüklenmez.");
  assert.deepEqual(decNotes.warnings, ['Bu aya yüklenmiş eski kasa ürün listesi (84 satır) sayılmıyor: Aralık AsilPOS\'tan geliyor (veri silinmedi, durur).']);
  // Kasa raporunu bekleyen günler bilgi satırında (uyarı değil)
  const held = asilposMonthStatus({ month: "2026-12", switchDay: S, today: "2026-12-04", modpos: null, asilpos: { days: 4, last: "2026-12-04" }, held: { from: "2026-12-04", to: "2026-12-04" } })!;
  assert.deepEqual(held.held, { from: "2026-12-04", to: "2026-12-04" });
  assert.equal(
    plain(asilposMonthNotes(held, S).info),
    "Aralık AsilPOS'tan geliyor: satışlar her gün sonunda kendiliğinden gelir (4 gün geldi, son gün 4 Aralık; 4 Aralık kasa raporu girilince sayılır). Eski kasa ürün listesi yüklenmez.",
  );
  assert.equal("held" in dec, false, "bekleyen gün yoksa alan yok");
  // Çok şube (inceleme 27 Kasım): iki kasa kendi raporunu bekliyorsa "Tümü"nün metni kasa kasa; şube adı yoksa aralık
  const two = asilposMonthStatus({
    month: "2026-12",
    switchDay: S,
    today: "2026-12-20",
    modpos: null,
    asilpos: { days: 9, last: "2026-12-19" },
    held: { from: "2026-12-11", to: "2026-12-19", tills: [{ branchId: "kadikoy", from: "2026-12-11", to: "2026-12-15" }, { branchId: "marina", from: "2026-12-16", to: "2026-12-19" }] },
  })!;
  const names: Record<string, string> = { kadikoy: "Kadıköy", marina: "Marina" };
  assert.equal(plain(heldText(two.held, (id) => names[id])), "; Kadıköy 11–15 Aralık, Marina 16–19 Aralık kasa raporu girilince sayılır");
  assert.match(plain(asilposMonthNotes(two, S, (id) => names[id]).info), /\(9 gün geldi, son gün 19 Aralık; Kadıköy 11–15 Aralık, Marina 16–19 Aralık kasa raporu girilince sayılır\)/);
  assert.equal(plain(heldText(two.held)), "; 11–19 Aralık kasa raporu girilince sayılır");
  assert.equal(heldText(null), "");
  assert.equal(
    plain(asilposMonthNotes(asilposMonthStatus({ month: "2027-01", switchDay: S, today: "2026-12-04", modpos: null, asilpos: null })!, S).info),
    "Ocak AsilPOS'tan geliyor: satışlar her gün sonunda kendiliğinden gelir. Eski kasa ürün listesi yüklenmez.",
  );
  assert.equal(plain(dayRangeTR("2026-11-09", "2026-11-09")), "9 Kasım");
  assert.equal(dayRangeTR("2026-11-01", "2026-11-19"), "1–\u206019\u00a0Kasım", "telefonda çizgiden sonra kırılmaz");
  assert.deepEqual(["2026-08-03", "2026-11-10", "2026-04-01"].map((d) => plain(dayAblativeTR(d))), ["3 Ağustos'tan", "10 Kasım'dan", "1 Nisan'dan"]);
});

test("içe aktarma kuralı: AsilPOS ayında red; geçiş ayında liste en çok geçiş gününden önceki güne kadar; öteki aylar bugünkü gibi", () => {
  const S = "2026-11-10";
  const asilpos = modposImportRule("2026-12", S, "2026-12-05");
  assert.equal(asilpos.ok, false);
  assert.match(asilpos.ok ? "" : asilpos.error, /^Aralık 2026 AsilPOS'tan geliyor; eski kasa ürün listesi yüklenmez\./);
  // Geçiş ayı sürerken: verilen ya da dün, en çok geçiş gününden önceki gün
  assert.deepEqual(modposImportRule("2026-11", S, "2026-11-06"), { ok: true, through: "2026-11-05" }, "geçiş günü gelmedi: dün");
  assert.deepEqual(modposImportRule("2026-11", S, "2026-11-20"), { ok: true, through: "2026-11-09" }, "dün geçiş gününden sonra: kırpılır");
  assert.deepEqual(modposImportRule("2026-11", S, "2026-11-20", "2026-11-04"), { ok: true, through: "2026-11-04" }, "kısa liste");
  assert.deepEqual(modposImportRule("2026-11", S, "2026-11-20", "2026-11-15"), { ok: true, through: "2026-11-09" });
  // Geçiş ayı bittikten sonra: kayıt silinmez (ayın tamamı sayılsaydı AsilPOS günleri sayılmazdı), verilen ya da 9 Kasım
  assert.deepEqual(modposImportRule("2026-11", S, "2026-12-02"), { ok: true, through: "2026-11-09" });
  assert.deepEqual(modposImportRule("2026-11", S, "2026-12-02", "2026-11-07"), { ok: true, through: "2026-11-07" });
  assert.deepEqual(modposImportRule("2026-11", S, "2026-12-02", "2026-12-01"), { ok: true, through: "2026-11-09" }, "başka ayın günü");
  // Geçiş gününden önceki ay ve geçiş günü yokken: bugünkü kural (biten ay ayın tamamı, süren ay dün)
  assert.deepEqual(modposImportRule("2026-10", S, "2026-11-20"), { ok: true, through: null });
  assert.deepEqual(modposImportRule("2026-11", null, "2026-11-20"), { ok: true, through: "2026-11-19" });
  assert.deepEqual(modposImportRule("2026-10", null, "2026-11-20"), { ok: true, through: null });
  // Ayın 1'i geçiş günü: o ay bütünüyle AsilPOS
  assert.equal(modposImportRule("2026-12", "2026-12-01", "2026-12-10").ok, false);
  assert.equal(monthSource("2026-11", "2026-12-01"), "modpos");
});

test("kaynak: veri kümesi geçiş günü yokken AsilPOS'u hiç okumaz; Satışlar ve eylemler kuralı tek yerden alır", () => {
  const merged = read("src/server/data/asilpos-sales.ts");
  // Geçiş günü yoksa okuma yapılmadan döner (AsilPOS tablosu okunmaz; satırlar ve kapsam aynen)
  const fn = merged.slice(merged.indexOf("export async function mergeWithAsilpos"));
  assert.ok(fn.indexOf("if (S === null || countFrom === null) return") < fn.indexOf("await loadAsilposMonthSales("));
  const dataset = read("src/server/data/dataset.ts");
  assert.match(dataset, /switchDays: viewSwitchDays/);
  assert.match(dataset, /\.\.\.\(sales\.asilposSales \? \{ asilposSales: sales\.asilposSales \} : \{\}\)/);
  const actions = read("src/server/actions/sales.ts");
  // MK4-c: dosya yükleme (importSales) kalktı; kural yalnız elle satırın kapsam yazımında
  assert.doesNotMatch(actions, /importSales|parseSalesFile|clearMonthSales/);
  // Geçiş günü satırın şubesininki (denetim 21 Kasım #5): ModPOS'ta kalan şubenin (Marina) listesi her ay yazılır
  assert.match(actions, /const switchDay = await loadBranchSwitchDay\(lineBranch\);\n\s+if \(monthSource\(month, switchDay\) === "asilpos"\)/, "AsilPOS ayına elle satır eklenmez");
  // Geçiş ayının ilk elle satırı listeyi içe aktarmanın kuralıyla başlatır (denetim B08 incelemesi)
  assert.match(actions, /if \(n === 0 && monthSource\(month, switchDay\) === "gecis"\) \{\n\s+const rule = modposImportRule\(month, switchDay, todayTR\(\), null\);\n\s+if \(rule\.ok\) await writeCoverage\(tx, sube, month, rule\.through\);/);
  // AsilPOS'un sayıldığı ilk gün ve ayların ModPOS listesi Marina'nın kendi kapsam kaydından (readCoverage), görünümün
  // listelerinin son günü görünümün şubesinden ("Tümü"de ortak kayıt)
  // Çok şube: her kasanın sayılma günü kendi şubesinin kaydıyla (posCountFroms, coverageOf)
  assert.match(merged, /const froms = posCountFroms\(input\.switchDays, input\.salesLines, input\.coverageOf\);/);
  assert.match(merged, /const through = modposThroughOf\(m, ownCoverage\);/);
  assert.doesNotMatch(merged, /asilposSalesCountFrom\(S, input\.salesLines, input\.coverage\)|modposThroughOf\(m, input\.coverage\)/);
  assert.match(dataset, /const coverage = coverageOf\(tumuMu\(scope\) \? null : scope\);/);
  assert.match(dataset, /const tillCoverage = \(branchId: string\) => coverageOf\(branchId\);/);
  assert.match(dataset, /loadPosTills\(db\)/, "AsilPOS kasaları kütükten");
  assert.match(dataset, /readCoverage\(storedCoverage\(SALES_COVERAGE_KEY\), storedCoverage\(SALES_COVERAGE_BRANCH_KEY\), branchId\)/);
  assert.match(read("src/server/data/stock-estimate.ts"), /readCoverage\(stored\(SALES_COVERAGE_KEY\), stored\(SALES_COVERAGE_BRANCH_KEY\), branchId\)/);
  assert.doesNotMatch(dataset + read("src/server/data/stock-estimate.ts"), /parseCoverage\(/, "ortak kayıt yalnız readCoverage'dan");
  // İçe aktarma kartının "… tarihine kadar"ı yazılan şubenin (currentWriteBranch; "Tümü"de Tuzla) listesinden: "Tümü"de
  // Marina'nın listesinin günü (asilpos.modpos) ya da son yükleyenin ortak kaydı gösterilmez
  assert.match(dataset, /writeCoverage: coverageOf\(writeBranch\),/);
  const salesPage = read("src/app/panel/satislar/page.tsx");
  assert.match(salesPage, /const writeHasList = sales\.lines\.some\(\(l\) => !l\.line\.asilpos && \(l\.line\.branchId \?\? DEFAULT_BRANCH_ID\) === writeId\);/);
  // "Tümü"de birden çok şubeye yüklenebiliyorsa tek gün yazılmaz (kart şubeyi sorar); yoksa yazılan şubenin kaydı
  assert.match(salesPage, /const coveredThrough =\s+writable\.length > 1\s+\? null\s+: writeHasList\s+\? \(model\.ds\.writeCoverage\?\.\[month\] \?\? null\)/);
  assert.match(salesPage, /coveredThrough=\{coveredThrough\}/);
  // Süren ayın kasa raporundan sonraki AsilPOS günleri bekler (kasa raporlarının son günü; AsilPOS'un yedek ay satırları,
  // B09 G6, rapor sayılmaz)
  assert.match(dataset, /const reportRows = till\.filter\(isReportRow\);/);
  assert.match(dataset, /const reportRows = input\.till\.filter\(\(r\) => isReportRow\(r\) && tills\.has\(r\.branchId \?\? DEFAULT_BRANCH_ID\)\);/);
  assert.match(dataset, /\n\s+lastTillDays,\n/);
  // Görünümün geçiş günü: ModPOS'ta kalan şube seçiliyken yok (denetim 21 Kasım #5)
  assert.match(dataset, /const settings = \{ \.\.\.storedSettings, asilposGecisGunu: scopeSwitchDay\(allSwitchDays, scope\), acikGun: calendar\.value\.openDays \};/);
  // "Tümü"nün kasaları ana para birimindekiler (P4): yabancı para birimli şubenin geçiş günü Tümü'de sayılmaz
  assert.match(dataset, /const viewSwitchDays: SwitchDays =\s+(?:\/\/[^\n]*\n\s+)?scope === ALL_BRANCHES && yabanciIds\.size \? Object\.fromEntries\(Object\.entries\(allSwitchDays\)\.filter\(\(\[id\]\) => !yabanciIds\.has\(id\)\)\) : scopeSwitchDays\(allSwitchDays, scope\);/);
  // Tahmin: kullanılmayan günlük satır okunmaz, istek başına uyarı yazılmaz (denetim E-08 hız kısmı)
  for (const f of ["src/server/data/dataset.ts"]) {
    const src = read(f);
    assert.doesNotMatch(src, /loadDailyProductSales|console\.warn\("\[tahmin\]/, f);
  }
});
