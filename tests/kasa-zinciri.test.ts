// Kasa zinciri (Faz 3, 23 Kasım 2026; docs/ASILPOS.md › Kasa zinciri, Kasadan çıkanlar AsilPOS'tan): gövdenin açılış alanları
// (z.expectedOpening, z.openingDiff, z.openingReason) ve kasa hareketleri (cashMoves) okunur, bozuk gelen günü reddetmez;
// ertesi günün beklenen açılışı (nextOpening) kayıtlı Kasa raporundan ya da AsilPOS'un sayımından, AsilPOS'un otomatik
// raporunda gelen gövdenin değeriyle (rapor yanıttan sonra yazılır); kasa hareketlerinin "Kasadan çıkanlar"a planı
// (kimlikle, elle girilmiş eşi bire bir sahiplenilir, gelmeyen AsilPOS satırı kalkar, giriş satıra girmez); kilit metni;
// otomatik raporun notu ve gün görünümü. Veritabanı tarafı tests/kasa-zinciri-db.test.ts'te.
// Çalıştırma: npx tsx --test tests/kasa-zinciri.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { cashOutWritesExpense } from "../src/lib/cash-outs";
import {
  ASILPOS_CASH_OUT_BY,
  ASILPOS_CASH_OUT_TEXT,
  asilposAwaitingCategory,
  asilposCashOutChange,
  asilposInsertedRow,
  ASILPOS_RECIPIENT_MAX,
  asilposRecipient,
  planAsilposCashOuts,
  planAsilposDetach,
  planAsilposRecipientFill,
  type AsilposCashOutRow,
} from "../src/lib/asilpos/cash-moves";
import { parsePosDay, type PosCashMove } from "../src/lib/asilpos/day";
import { nextOpeningOf } from "../src/lib/asilpos/devir";
import { TEL_KAYNAK } from "../src/lib/asilpos/eski-adlar";
import { asilposDayDetail } from "../src/lib/asilpos/gun-ayrinti";
import { autoValuesOf, autoValuesOfReport, dayHash, mergeAuto, type AutoValues } from "../src/lib/asilpos/gun-sonu";
import { money } from "../src/lib/format";
import { ANA_PARA_BICIMI } from "../src/lib/para";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
/** Gövdelerin denetlendiği an: 23 Kasım 2026 öğlen */
const NOW = new Date("2026-11-23T12:00:00+03:00");
const golden = () => JSON.parse(read("tests/fixtures/asilpos-gun.golden.json")) as Record<string, unknown> & { z: Record<string, unknown>; cashMoves: Record<string, unknown>[] };
const parse = (body: unknown) => {
  const r = parsePosDay(JSON.stringify(body), NOW);
  assert.ok(r.ok, r.ok ? "" : `400: ${r.field}`);
  return r.data;
};
/** Okunamayan alanların günlüğü (parsePosDay console.warn'a yazar) */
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

// ---------------------------------------------------------------- Gövde

test("gövde: Faz 3 alanları isteğe bağlı (eski AsilPOS göndermez); gelince açılışın beklenen tutarı, işaretli farkı ve nedeni, kasa hareketleri okunur", () => {
  const old: Record<string, unknown> & { z: Record<string, unknown> } = golden();
  delete old.cashMoves;
  for (const k of ["expectedOpening", "openingDiff", "openingReason"]) delete old.z[k];
  const o = parse(old);
  assert.deepEqual([o.z.expectedOpening, o.z.openingDiff, o.z.openingReason, o.cashMoves], [undefined, undefined, undefined, undefined]);

  const b = golden();
  b.z.openingDiff = -20.556;
  b.z.openingReason = `  ${"x".repeat(300)}  `;
  const d = parse(b);
  assert.equal(d.z.openingDiff, -20.56, "fark işaretli, iki ondalık");
  assert.equal(d.z.openingReason?.length, 200, "neden 200 karaktere kırpılır");
  b.z.expectedOpening = null;
  b.z.openingDiff = null;
  b.z.openingReason = "";
  const n = parse(b);
  assert.deepEqual([n.z.expectedOpening, n.z.openingDiff, n.z.openingReason], [null, null, null], "beklenen yok; boş neden null");
  assert.deepEqual(parse({ ...golden(), cashMoves: [] }).cashMoves, [], "hareketsiz gün boş dizi (eski AsilPOS'tan ayrı)");
  const m = parse(golden()).cashMoves!;
  assert.deepEqual(m[0], { id: "01M5WDWP40S3V9J8M2N4P6Q8T0", kind: "harcama", amount: 120, description: "Buz", at: "2026-10-26T15:40:00.000Z", categoryId: 1 });
  // Teslimin alıcısı (AsilPOS 25 Kasım 2026): yalnız teslimde gelir; harcamada alan hiç yok
  assert.equal(m[1].kind, "teslim");
  assert.equal(m[1].recipient, "Patron");
  assert.ok(!("recipient" in m[0]) && !("recipient" in m[2]));
});

test("gövde: teslimin alıcısı bozuk gelirse yalnız alıcı düşer, liste ve gün kalır", () => {
  for (const bad of [5, null, { ad: "Okan" }, "x".repeat(1001)]) {
    const b = golden();
    b.cashMoves[1].recipient = bad;
    const r = parsePosDay(JSON.stringify(b), NOW);
    assert.ok(r.ok, `${JSON.stringify(bad)}: gün reddedilmez`);
    assert.equal(r.data.cashMoves?.length, 3, `${JSON.stringify(bad)}: liste düşmez`);
    assert.equal(r.data.cashMoves?.[1].recipient, undefined);
    assert.equal(asilposRecipient(r.data.cashMoves![1]), null);
  }
});

test("Kime: AsilPOS teslimin alıcısı satırın Kime'si olur (yalnız teslimde, sadeleşir, en çok 60)", () => {
  const t = (recipient: unknown, kind: PosCashMove["kind"] = "teslim") => asilposRecipient({ ...move("01K", kind, 100), recipient } as PosCashMove);
  assert.equal(t("Patron"), "Patron");
  assert.equal(t("  Okan   Bey  "), "Okan Bey");
  assert.equal(t("Ç".repeat(100))?.length, ASILPOS_RECIPIENT_MAX);
  assert.equal(t("   "), null, "boş ad Kime yazmaz");
  assert.equal(t(undefined), null, "eski AsilPOS: alıcı yok");
  assert.equal(t("Patron", "harcama"), null, "harcamada alıcı Kime olmaz (yer panelden)");
  assert.equal(t("Patron", "giris"), null);
});

test("Kime: boş Kime'li sahiplenilen ve önceden yazılmış AsilPOS teslimi dolar; panelde yazılmış Kime ve yeniden yazılan satır dokunulmaz", () => {
  const withTo = (id: string, amount: number, recipient?: string): PosCashMove => ({ ...move(id, "teslim", amount), ...(recipient ? { recipient } : {}) });
  const moves = [withTo("01A", 200, "Patron"), withTo("01B", 300, "Banka"), withTo("01C", 400, "Okan"), withTo("01D", 50), move("01E", "harcama", 80)];
  const rows = [
    { id: 1, asilposId: moves[0].id, store: null }, // eski sürümün yazdığı satır: dolar
    { id: 2, asilposId: moves[1].id, store: "Patrona (elle)" }, // panelde yazılmış Kime: dokunulmaz
    { id: 3, asilposId: null, store: "" }, // elle girilmiş eş, sahiplenilecek: dolar
    { id: 4, asilposId: moves[3].id, store: null }, // alıcısız teslim: boş kalır
    { id: 5, asilposId: moves[4].id, store: null }, // harcama: Kime değil
    { id: 6, asilposId: "01Z".padEnd(26, "0"), store: null }, // gövdede olmayan satır
  ];
  assert.deepEqual(planAsilposRecipientFill(moves, rows, [{ rowId: 3, move: moves[2] }]), [
    { rowId: 3, store: "Okan" },
    { rowId: 1, store: "Patron" },
  ]);
  // Tutarı ya da türü değişip yeniden yazılan satır (plan.update) yazımda dolar, burada atlanır
  assert.deepEqual(planAsilposRecipientFill(moves, rows, [], new Set([1])), []);
});

test("gövde: bozuk Faz 3 alanı günü reddetmez (400 AsilPOS'ta kalıcı): alan düşer, günlüğe yazılır; bozuk tek hareket bütün listeyi düşürür", () => {
  const cases: [string, (b: ReturnType<typeof golden>) => void, string][] = [
    ["eksi beklenen", (b) => void (b.z.expectedOpening = -5), "z.expectedOpening"],
    ["metin fark", (b) => void (b.z.openingDiff = "100"), "z.openingDiff"],
    ["sayı neden", (b) => void (b.z.openingReason = 12), "z.openingReason"],
    ["dizi değil", (b) => void ((b as Record<string, unknown>).cashMoves = { id: 1 }), "cashMoves"],
    ["kimlik ULID değil", (b) => void (b.cashMoves[0].id = "hareket-1"), "cashMoves"],
    ["bilinmeyen tür", (b) => void (b.cashMoves[1].kind = "iade"), "cashMoves"],
    ["sıfır tutar", (b) => void (b.cashMoves[2].amount = 0), "cashMoves"],
    ["kesirli kategori", (b) => void (b.cashMoves[0].categoryId = 1.5), "cashMoves"],
    ["aynı kimlik iki kez", (b) => void (b.cashMoves[2].id = b.cashMoves[0].id), "cashMoves"],
    // İnceleme (LM-3): biçime uyan ama takvimde olmayan an satırın saatine Invalid Date yazdırıp günü 500'e düşürüyordu
    ["olmayan an", (b) => void (b.cashMoves[0].at = "2026-10-26T25:99:00.000Z"), "cashMoves"],
    ["metin an", (b) => void (b.cashMoves[1].at = "2026-10-26Tbozuk"), "cashMoves"],
  ];
  for (const [name, edit, field] of cases) {
    const b = golden();
    edit(b);
    const { value: r, warned } = quiet(() => parsePosDay(JSON.stringify(b), NOW));
    assert.ok(r.ok, `${name}: gün reddedilmez`);
    const dropped = field.startsWith("z.") ? r.data.z[field.slice(2) as "expectedOpening"] : r.data.cashMoves;
    assert.equal(dropped, undefined, `${name}: alan düşer`);
    assert.ok(warned.some((w) => w.includes(field)), `${name}: günlükte ${field}`);
  }
});

// ---------------------------------------------------------------- Ertesi günün beklenen açılışı (nextOpening)

const Z = { countedCash: 1_279.5 };
const report = { id: 7, countedCash: 1_279.5, handedOver: 0 };
/** AsilPOS'un otomatik raporunun son yazdığı değerler (asilpos_day_ends.autoValues) */
const auto = (counted: number | null, handed = 0) => ({ reportId: 7, autoValues: { countedCash: counted, handedOver: handed } as unknown as AutoValues });

test("devir: sayılmayan gün (geçişten önce) null; rapor yoksa AsilPOS'un sayımı, sayım da yoksa null", () => {
  assert.equal(nextOpeningOf({ counted: false, z: Z, report, auto: null }), null);
  // Kaynak telde eski adla (kurulu kasa yenisini tanımaz, devri bütünüyle reddeder)
  assert.deepEqual(nextOpeningOf({ counted: true, z: Z, report: null, auto: null }), { amount: 1_279.5, source: TEL_KAYNAK });
  assert.equal(nextOpeningOf({ counted: true, z: { countedCash: null }, report: null, auto: null }), null);
  assert.equal(nextOpeningOf({ counted: true, z: null, report: null, auto: null }), null);
});

test("devir: kişinin yazdığı ya da üstlendiği Kasa raporu geçer (sayılan − teslim)", () => {
  const human = { id: 9, countedCash: 1_500, handedOver: 300 };
  assert.deepEqual(nextOpeningOf({ counted: true, z: Z, report: human, auto: null }), { amount: 1_200, source: "kasa_raporu" });
  // Rapor AsilPOS'un otomatiğiydi ama kişi üstlendi (durum başka raporu gösteriyor ya da otomatik değer silinmiş)
  assert.deepEqual(nextOpeningOf({ counted: true, z: Z, report: human, auto: { reportId: 3, autoValues: null } }), { amount: 1_200, source: "kasa_raporu" });
  assert.deepEqual(nextOpeningOf({ counted: true, z: Z, report: { ...human, id: 7 }, auto: { reportId: 7, autoValues: null } }), { amount: 1_200, source: "kasa_raporu" });
});

test("devir: AsilPOS'un elle değişmemiş otomatik raporunda gelen gövdenin sayımı (rapor yanıttan sonra yazılır; yeniden sayımın yanıtı eskiyi söylemez)", () => {
  // İlk gönderim 1.279,50 saydı, rapor öyle yazıldı; yeniden sayım 1.300,00 diyor: rapor da 1.300,00 olacak
  assert.deepEqual(nextOpeningOf({ counted: true, z: { countedCash: 1_300 }, report, auto: auto(1_279.5) }), { amount: 1_300, source: "kasa_raporu" });
  // Sayımsız yeniden kapanış: rapor sayımını korur
  assert.deepEqual(nextOpeningOf({ counted: true, z: { countedCash: null }, report, auto: auto(1_279.5) }), { amount: 1_279.5, source: "kasa_raporu" });
  // Kişi otomatik raporun sayımını düzeltti (1.250,00): düzeltmesi kalır
  assert.deepEqual(nextOpeningOf({ counted: true, z: { countedCash: 1_300 }, report: { ...report, countedCash: 1_250 }, auto: auto(1_279.5) }), { amount: 1_250, source: "kasa_raporu" });
  // Kişi teslim yazdı (200): sayım yeni gövdeden, teslim kişiden
  assert.deepEqual(nextOpeningOf({ counted: true, z: { countedCash: 1_300 }, report: { ...report, handedOver: 200 }, auto: auto(1_279.5) }), { amount: 1_100, source: "kasa_raporu" });
});

test("devir: tutarsız rapor (teslim sayılandan büyük) eksi devir vermez, null (AsilPOS kendi sayımına döner)", () => {
  // Kişi teslimi 1.000,00 yazdı; yeniden sayım 900,00 geldi: birleştirme sayılanı gövdeden, teslimi kişiden alır
  assert.equal(nextOpeningOf({ counted: true, z: { countedCash: 900 }, report: { ...report, handedOver: 1_000 }, auto: auto(1_279.5) }), null);
  // Kişinin raporu da: sayılan 500, teslim 600
  assert.equal(nextOpeningOf({ counted: true, z: Z, report: { id: 9, countedCash: 500, handedOver: 600 }, auto: null }), null);
  // Sıfır devir geçerlidir (hepsi teslim edildi)
  assert.deepEqual(nextOpeningOf({ counted: true, z: Z, report: { id: 9, countedCash: 600, handedOver: 600 }, auto: null }), { amount: 0, source: "kasa_raporu" });
});

test("devir: otomatik raporun hesabı birleştirmenin (mergeAuto) aynısı", () => {
  const base = { ...autoValuesOf("2026-11-22", zOf(1_279.5), { count: 0, total: 0, note: null }, null, ANA_PARA_BICIMI) };
  const scenarios: [string, Partial<AutoValues>, number | null][] = [
    ["değişmemiş, yeni sayım", {}, 1_300],
    ["sayım elle düzeltildi", { countedCash: 1_250 }, 1_300],
    ["teslim elle yazıldı", { handedOver: 150 }, 1_300],
    ["sayımsız yeniden kapanış", {}, null],
  ];
  for (const [name, edited, next] of scenarios) {
    const current = { ...base, ...edited } as AutoValues;
    const merged = mergeAuto(current, base, autoValuesOf("2026-11-22", zOf(next), { count: 0, total: 0, note: null }, null, ANA_PARA_BICIMI)).values;
    const got = nextOpeningOf({
      counted: true,
      z: { countedCash: next },
      report: { id: 7, countedCash: Number(current.countedCash), handedOver: Number(current.handedOver) },
      auto: { reportId: 7, autoValues: base },
    });
    assert.deepEqual(got, { amount: Math.round((Number(merged.countedCash) - Number(merged.handedOver)) * 100) / 100, source: "kasa_raporu" }, name);
  }
  // autoValuesOfReport'un okuduğu rapor alanlarıyla da aynı (sayılan ve teslim)
  assert.equal(autoValuesOfReport({ ...base, countedCash: 10, handedOver: 2 } as never).countedCash, 10);
});

function zOf(countedCash: number | null) {
  return {
    zNo: 11,
    receipts: 26,
    zTotal: 6_285,
    cash: 1_255,
    card: 5_030,
    mealCard: 0,
    online: 0,
    other: 0,
    offRevenue: 1_065,
    discounts: 90,
    openingCash: 1_120,
    cashOut: 800,
    countedCash,
    handedOver: 0,
    cashDiff: countedCash === null ? null : -295.5,
  };
}

// ---------------------------------------------------------------- Kasadan çıkanlar: plan

const move = (id: string, kind: PosCashMove["kind"], amount: number, categoryId: number | null = null): PosCashMove => ({
  id: id.padEnd(26, "0"),
  kind,
  amount,
  description: kind,
  at: "2026-11-22T13:45:00.000Z",
  categoryId,
});
const row = (id: number, kind: "harcama" | "teslim", amount: number, asilposId: string | null = null, createdAt = `2026-11-22T0${id}:00:00.000Z`): AsilposCashOutRow => ({
  id,
  kind,
  amount,
  asilposId: asilposId && asilposId.padEnd(26, "0"),
  createdAt: new Date(createdAt),
});

test("plan: yeni hareket satır olur, aynı kimlik yeniden gelince satırı günceller (eklemez); giriş satıra girmez", () => {
  const moves = [move("01A", "harcama", 800, 3), move("01B", "teslim", 200), move("01C", "giris", 50)];
  const first = planAsilposCashOuts(moves, []);
  assert.deepEqual(
    first.insert.map((m) => [m.id.slice(0, 3), m.kind]),
    [
      ["01A", "harcama"],
      ["01B", "teslim"],
    ],
  );
  assert.deepEqual([first.adopt, first.update, first.remove], [[], [], []]);
  const again = planAsilposCashOuts(moves, [row(1, "harcama", 800, "01A"), row(2, "teslim", 200, "01B")]);
  assert.deepEqual([again.insert, again.adopt, again.update, again.remove], [[], [], [], []], "aynı gövde: değişiklik yok");
  const changed = planAsilposCashOuts([move("01A", "harcama", 850, 3), move("01B", "teslim", 200)], [row(1, "harcama", 800, "01A"), row(2, "teslim", 200, "01B")]);
  assert.deepEqual(
    changed.update.map((u) => [u.rowId, u.move.amount]),
    [[1, 850]],
  );
});

test("plan: elle girilmiş eş (aynı tür, aynı tutar, AsilPOS'a bağlanmamış) bire bir sahiplenilir, en eskisi önce; tutmayan elle satır kalır", () => {
  const rows = [row(1, "harcama", 800), row(2, "harcama", 800), row(3, "teslim", 800), row(4, "harcama", 120.01)];
  const p = planAsilposCashOuts([move("01A", "harcama", 800, 3), move("01B", "harcama", 120)], rows);
  assert.deepEqual(
    p.adopt.map((a) => [a.rowId, a.move.id.slice(0, 3)]),
    [[1, "01A"]],
    "en eski eş; teslim ve 1 kuruş farklı satır sahiplenilmez",
  );
  assert.deepEqual(
    p.insert.map((m) => m.id.slice(0, 3)),
    ["01B"],
  );
  // İki aynı hareket iki ayrı elle satırı sahiplenir (bire bir)
  const two = planAsilposCashOuts([move("01A", "harcama", 800), move("01B", "harcama", 800), move("01C", "harcama", 800)], rows);
  assert.deepEqual(
    two.adopt.map((a) => a.rowId),
    [1, 2],
  );
  assert.equal(two.insert.length, 1);
  // Başka AsilPOS satırı (kimliği gövdede yok) sahiplenilmez, kaldırılır
  const gone = planAsilposCashOuts([move("01A", "harcama", 800)], [row(5, "harcama", 800, "01Z")]);
  assert.deepEqual([gone.adopt, gone.insert.length, gone.remove], [[], 1, [5]]);
});

test("plan: gövdede olmayan AsilPOS satırı kaldırılır; elle girilmiş satıra dokunulmaz", () => {
  const p = planAsilposCashOuts([move("01A", "harcama", 800)], [row(1, "harcama", 800, "01A"), row(2, "teslim", 200, "01B"), row(3, "harcama", 45)]);
  assert.deepEqual([p.remove, p.insert, p.adopt, p.update], [[2], [], [], []]);
  assert.deepEqual(planAsilposCashOuts([], [row(1, "harcama", 800, "01A"), row(3, "harcama", 45)]).remove, [1], "hareketsiz gün: AsilPOS satırları kalkar");
});

test("kilit: AsilPOS satırının tutarı, türü ve günü değişmez; yer, belge, fotoğraf ve kategori serbest; elle satır serbest", () => {
  const prev = { asilposId: "01M81R1GV0K7Q2W9X4Y6Z8A0B2", kind: "harcama" as const, amount: 800, date: "2026-11-22" };
  assert.equal(asilposCashOutChange(prev, { kind: "harcama", amount: 800, date: "2026-11-22" }), null);
  assert.equal(asilposCashOutChange(prev, { kind: "harcama", amount: 800.004, date: "2026-11-22" }), null, "kuruş altı yuvarlama");
  assert.equal(asilposCashOutChange(prev, { kind: "harcama", amount: 750, date: "2026-11-22" }), ASILPOS_CASH_OUT_TEXT.locked);
  assert.equal(asilposCashOutChange(prev, { kind: "teslim", amount: 800, date: "2026-11-22" }), ASILPOS_CASH_OUT_TEXT.locked);
  assert.equal(asilposCashOutChange(prev, { kind: "harcama", amount: 800, date: "2026-11-21" }), ASILPOS_CASH_OUT_TEXT.locked);
  assert.equal(asilposCashOutChange({ ...prev, asilposId: null }, { kind: "teslim", amount: 1, date: "2026-11-01" }), null);
  for (const t of Object.values(ASILPOS_CASH_OUT_TEXT)) assert.match(t, /AsilPOS/, "metin satırın kaynağını söyler");
});

test("ayırma: sayılmayan günde AsilPOS'un açtığı satır kalkar, sahiplenilen elle satır ve tedarikçi ödemesine bağlı satır kalır; kaydı silinen sayılan günde hepsi kalır", () => {
  const asilpos = { createdBy: null, createdByName: ASILPOS_CASH_OUT_BY };
  const rows = [
    { id: 1, asilposId: "01A", ...asilpos, paid: false },
    { id: 2, asilposId: "01B", createdBy: 5, createdByName: "Ayşe", paid: false },
    { id: 3, asilposId: "01C", ...asilpos, paid: true },
    { id: 4, asilposId: null, createdBy: 5, createdByName: "Ayşe", paid: false },
    // Açanı silinmiş elle satır (createdBy null) AsilPOS'un değil
    { id: 5, asilposId: "01D", createdBy: null, createdByName: "Ayşe", paid: false },
  ];
  assert.deepEqual(planAsilposDetach(rows, "drop"), { remove: [1], release: [2, 3, 5] });
  assert.deepEqual(planAsilposDetach(rows, "release"), { remove: [], release: [1, 2, 3, 5] });
  assert.equal(asilposInsertedRow({ asilposId: null, ...asilpos }), false, "AsilPOS'tan ayrılmış satır artık elle satır");
});

test("kategori bekleyen AsilPOS harcaması: yalnız AsilPOS'un açtığı, kaydı olmayan ve personelin kategorisiyle gelmeyen harcama; personelin düzeltmesinde kural", () => {
  const staffCat = (id: number) => id === 3;
  const r = { asilposId: "01A", createdBy: null, createdByName: ASILPOS_CASH_OUT_BY, kind: "harcama" as const, hasExpense: false };
  assert.equal(asilposAwaitingCategory(r, null, staffCat), true, "kategorisiz");
  assert.equal(asilposAwaitingCategory(r, 99, staffCat), true, "personelin seçemediği kategori");
  assert.equal(asilposAwaitingCategory(r, 3, staffCat), false, "kategoriyle geldi: kaydı eşitlemede açıldı, yoksa yönetici kaldırdı");
  assert.equal(asilposAwaitingCategory(r, undefined, staffCat), false, "hareket saklı gövdede yok");
  assert.equal(asilposAwaitingCategory({ ...r, hasExpense: true }, null, staffCat), false);
  assert.equal(asilposAwaitingCategory({ ...r, kind: "teslim" }, null, staffCat), false);
  assert.equal(asilposAwaitingCategory({ ...r, createdBy: 5, createdByName: "Ayşe" }, null, staffCat), false, "sahiplenilen elle satır");
  // cashOutWritesExpense: personelin düzeltmesi
  const edit = { admin: false, mode: "edit" as const, kind: "harcama" as const, docType: "yok" as const, requested: false, hasExpense: false, prevDocType: "yok" as const };
  assert.equal(cashOutWritesExpense({ ...edit, asilposAwaitingCategory: true }), true, "kategori bekleyen: yeni satırın kuralı");
  assert.equal(cashOutWritesExpense({ ...edit, asilposAwaitingCategory: true, docType: "fatura" }), false, "faturalı değil");
  assert.equal(cashOutWritesExpense({ ...edit, asilposAwaitingCategory: false }), false, "kaydı kaldırılan AsilPOS satırı: geri gelmez");
  assert.equal(cashOutWritesExpense({ ...edit, prevDocType: "fatura", awaitingInvoice: false, asilposAwaitingCategory: false }), false, "sahiplenilen faturalı satır, faturası beklenmiyor");
  assert.equal(cashOutWritesExpense({ ...edit, prevDocType: "fatura", awaitingInvoice: true, asilposAwaitingCategory: false }), true, "faturası beklenen satır fişe döndü");
});

// ---------------------------------------------------------------- Otomatik rapor ve gün görünümü

const NO_OUTS = { count: 0, total: 0, note: null };
const fullZ = (o: Record<string, unknown> = {}) => ({ ...zOf(1_279.5), ...o });

test("otomatik rapor: açılış farkının nedeni nota yazılır; panelin devir denetimi yoksa AsilPOS'un farkı da", () => {
  // Panelde önceki rapor yok: AsilPOS'un beklediği ve farkı nota
  const v = autoValuesOf("2026-11-23", fullZ({ openingCash: 1_300, expectedOpening: 1_279.5, openingDiff: 20.5, openingReason: "Bozuk para eklendi" }), NO_OUTS, null, ANA_PARA_BICIMI);
  assert.match(String(v.note), /Açılış AsilPOS'ta beklenenden 20,50\s₺ fazla \(beklenen 1\.279,50\s₺\); neden: Bozuk para eklendi\./);
  // Panelin devriyle de tutmuyor: panelin cümlesi ve AsilPOS'ta yazılan neden
  const c = autoValuesOf("2026-11-23", fullZ({ openingCash: 1_300, expectedOpening: 1_279.5, openingDiff: 20.5, openingReason: "Bozuk para eklendi" }), NO_OUTS, { date: "2026-11-22", amount: 1_279.5 }, ANA_PARA_BICIMI);
  assert.match(String(c.note), /Açılış önceki raporun devrinden 20,50\s₺ fazla; AsilPOS'taki açılış yazıldı\. Neden \(AsilPOS\): Bozuk para eklendi\./);
  assert.doesNotMatch(String(c.note), /beklenenden/, "aynı fark iki kez yazılmaz");
  // Fark yok, neden yok: not değişmez
  const plain = autoValuesOf("2026-11-23", fullZ({ expectedOpening: 1_120, openingDiff: 0, openingReason: null }), NO_OUTS, null, ANA_PARA_BICIMI);
  assert.equal(plain.note, autoValuesOf("2026-11-23", fullZ(), NO_OUTS, null, ANA_PARA_BICIMI).note);
});

test("gün sonu e-postasının özeti Faz 3 alanlarıyla değişmez (yükseltmeden sonra yeniden gelen gün 'Düzeltildi' demez)", () => {
  const z = fullZ();
  const before = dayHash({ z, payments: [], ikram: [] });
  assert.equal(dayHash({ z: { ...z, expectedOpening: null, openingDiff: null, openingReason: null }, payments: [], ikram: [] }), before);
  assert.notEqual(dayHash({ z: { ...z, countedCash: 1_300 }, payments: [], ikram: [] }), before, "sayım değişti");
});

test("gün görünümü: açılışın beklenen tutarı, farkı ve nedeni; hareketler türüne göre (giriş yalnız burada)", () => {
  const d = parse(golden());
  const detail = asilposDayDetail(d, ANA_PARA_BICIMI);
  const sec = (t: string) => Object.fromEntries(detail.sections.find((x) => x.title === t)?.rows ?? []);
  assert.deepEqual(sec("Kasa açılışı (AsilPOS)"), { "Beklenen açılış": money(1_400), "Açılış farkı": `+${money(100)}`, "Farkın nedeni": "Sabah bozuk para eklendi" });
  // 25 Kasım 2026'dan altın gövdenin teslimi alıcısıyla (`recipient: "Patron"`): teslim kime gittiğiyle de dökülür
  assert.deepEqual(sec("Kasa hareketleri (AsilPOS)"), { Harcama: `1 · ${money(120)}`, Teslim: `1 · ${money(200)}`, "Teslim · Patron": `1 · ${money(200)}`, "Kasaya giren (giriş)": `1 · ${money(50)}` });
  const kabul = parse(JSON.parse(read("tests/fixtures/kabul-gunu-2026-11-22.json")));
  const k = asilposDayDetail(kabul, ANA_PARA_BICIMI);
  const ks = (t: string) => Object.fromEntries(k.sections.find((x) => x.title === t)?.rows ?? []);
  assert.deepEqual(ks("Kasa açılışı (AsilPOS)"), { "Beklenen açılış": "bilinmiyor" });
  assert.deepEqual(ks("Kasa hareketleri (AsilPOS)"), { Harcama: `1 · ${money(800)}`, Teslim: "yok", "Kasaya giren (giriş)": "yok" });
  // Eski AsilPOS'un gününde bölüm yok (uydurulmaz)
  const old: Record<string, unknown> & { z: Record<string, unknown> } = golden();
  delete old.cashMoves;
  for (const key of ["expectedOpening", "openingDiff", "openingReason"]) delete old.z[key];
  const titles = asilposDayDetail(parse(old), ANA_PARA_BICIMI).sections.map((x) => x.title);
  assert.ok(!titles.includes("Kasa açılışı (AsilPOS)") && !titles.includes("Kasa hareketleri (AsilPOS)"), titles.join(", "));
});

test("açılış nakdi düzeltmesi (kasa KASA-24S, z.openingCorrection): okunur, raporun notuna ve gün görünümüne yazılır; özeti değiştirmez", () => {
  const TEXT = "Açılış ₺1.500,00 yazılmıştı, ₺150,00 olarak düzeltildi";
  // Göndermeyen kasa (düzeltilmemiş gün ya da eski sürüm): alan yok
  assert.equal(parse(golden()).z.openingCorrection, undefined);
  const b = golden();
  b.z.openingCorrection = `  ${TEXT}  `;
  assert.equal(parse(b).z.openingCorrection, TEXT);
  b.z.openingCorrection = "x".repeat(300);
  assert.equal(parse(b).z.openingCorrection?.length, 200, "200 karaktere kırpılır");
  // Bozuk gelen alan günü reddetmez, yalnız alan düşer
  b.z.openingCorrection = 12;
  const bad = quiet(() => parsePosDay(JSON.stringify(b), NOW));
  assert.ok(bad.value.ok);
  if (bad.value.ok) assert.equal(bad.value.data.z.openingCorrection, undefined);
  assert.ok(bad.warned.some((w) => w.includes("z.openingCorrection")), bad.warned.join("\n"));

  // Otomatik raporun notu: düzeltme ayrı cümle, öbür açılış notlarından sonra
  const v = autoValuesOf("2026-11-23", fullZ({ openingCorrection: TEXT }), NO_OUTS, null, ANA_PARA_BICIMI);
  assert.match(String(v.note), /Düzeltme \(AsilPOS\): Açılış ₺1\.500,00 yazılmıştı, ₺150,00 olarak düzeltildi\./);
  const both = autoValuesOf("2026-11-23", fullZ({ openingCash: 1_300, expectedOpening: 1_279.5, openingDiff: 20.5, openingReason: "Bozuk para", openingCorrection: TEXT }), NO_OUTS, null, ANA_PARA_BICIMI);
  assert.match(String(both.note), /neden: Bozuk para\. Düzeltme \(AsilPOS\): Açılış ₺1\.500,00/);
  assert.equal(autoValuesOf("2026-11-23", fullZ({ openingCorrection: null }), NO_OUTS, null, ANA_PARA_BICIMI).note, autoValuesOf("2026-11-23", fullZ(), NO_OUTS, null, ANA_PARA_BICIMI).note, "düzeltilmemiş günde not aynı");

  // Gün görünümü: Kasa açılışı bölümünde satır; beklenen açılışı göndermeyen kasada da
  const sec = (d: ReturnType<typeof parse>) => Object.fromEntries(asilposDayDetail(d, ANA_PARA_BICIMI).sections.find((x) => x.title === "Kasa açılışı (AsilPOS)")?.rows ?? []);
  const withFix = golden();
  withFix.z.openingCorrection = TEXT;
  assert.equal(sec(parse(withFix))["Açılış düzeltmesi"], TEXT);
  for (const key of ["expectedOpening", "openingDiff", "openingReason"]) delete withFix.z[key];
  assert.deepEqual(sec(parse(withFix)), { "Açılış düzeltmesi": TEXT });

  // Gün sonu e-postasının özeti alanla değişmez (tutar zaten openingCash'te)
  const z = fullZ();
  assert.equal(dayHash({ z: { ...z, openingCorrection: TEXT }, payments: [], ikram: [] }), dayHash({ z, payments: [], ikram: [] }));
});
