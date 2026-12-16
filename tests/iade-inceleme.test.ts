// Önceki gün iadeleri (KP-17 c, panel), incelemenin bulguları: asistanın gun_sonu yanıtı nakit iadeyi ve iade özetini
// verir (kafenin yanıtı bugünkü gibi), muhasebe paketinde iade ayrı sekmede (kafenin paketi bugünkü gibi), Kasadan
// çıkanlar boşken formun Gün içinde çıkan'ı AsilPOS'un ön doldurmasına kalır, okunamayan blok otomatik raporun notunda,
// gün sonu e-postasında ve işlem geçmişinde söylenir, kesik belge listesi kuralı, tarayıcıya giden AsilPOS gününde blok
// yok (personele ödeme kanalları okunmaz). Gövde tests/fixtures/asilpos-gun-iade.json (kasanın biçimi).
// Veritabanlı eşi: tests/iade-gunler-arasi-db.test.ts.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { IADE_DOCS_MAX, iadeTutarsizligi, parsePosDay, type PosDayPush, type PosIadeler } from "../src/lib/asilpos/day";
import { autoValuesOf, renderDayEnd, type DayEndMail } from "../src/lib/asilpos/gun-sonu";
import { IADELER_OKUNAMADI_BASLIGI, IADELER_OKUNAMADI_TEXT, iadelerOf, iadelerOkunamadiOf, iadeOzetiOf, iadeTextLines } from "../src/lib/asilpos/iadeler";
import { blindNote } from "../src/lib/asilpos/kor-kasa";
import { staffAutoNote } from "../src/lib/asilpos/foto";
import { asilposDayOf, formAsilposDay, formOutsAuto, formOutsTotal } from "../src/lib/asilpos/prefill";
import { computeCash, type CashReportFields } from "../src/lib/cash-report";
import { buildPackageWorkbook, IADE_PACKAGE_NOTE, type PackageData } from "../src/lib/muhasebe/paket";
import { prefillPlan } from "../src/lib/photo-read/kasa";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { readTools, type DayEndRead, type ReadToolContext, type ReadToolDeps } from "../src/server/ai/assistant/read-tools";
import { runToolUse } from "../src/server/ai/assistant/tool-adapter";

/** Aracın JSON çıktısı: alanlarına testte doğrudan bakılır (JSON.parse'ın türü) */
type Json = ReturnType<typeof JSON.parse>;

const ROOT = join(__dirname, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const GOVDE = read("tests/fixtures/asilpos-gun-iade.json");
const NOW = new Date("2026-10-27T00:30:00+03:00");
const RECEIVED = "2026-10-26T21:20:00.000Z";
const sp = (s: string) => s.replace(/ /g, " ");

function oku(body: string): PosDayPush {
  const r = parsePosDay(body, NOW);
  if (!r.ok) throw new Error(`gövde okunmadı: ${r.field}`);
  return r.data;
}

/** Gövdenin iade bloğu değiştirilmiş hâli */
function withIadeler(change: (b: Record<string, unknown>) => unknown): string {
  const g = JSON.parse(GOVDE) as { iadeler: Record<string, unknown> };
  return JSON.stringify({ ...g, iadeler: change(structuredClone(g.iadeler)) });
}

function quiet<T>(f: () => T): T {
  const orig = console.warn;
  console.warn = () => {};
  try {
    return f();
  } finally {
    console.warn = orig;
  }
}

// ─── 1. Asistanın gun_sonu yanıtı ─────────────────────────────────────────────

async function gunSonu(iadeler: DayEndRead["iadeler"]): Promise<{ raw: string; day: Record<string, Json> }> {
  const d = oku(GOVDE);
  const end: DayEndRead = { receivedAt: RECEIVED, revision: 1, z: d.z, payments: d.payments, bankPos: null, okc: null, auto: null, ...(iadeler ? { iadeler } : {}) };
  const deps = {
    branches: async () => ({ scope: "marina", rows: DEFAULT_BRANCHES.map((b) => ({ ...b, active: true })) }),
    switchDays: async () => ({ marina: "2026-10-01" }),
    dayEnd: async () => ({ end, ikram: null }),
    zTotals: async () => new Map<string, number>(),
  } as unknown as ReadToolDeps;
  const r = await runToolUse(readTools(deps), { id: "t", name: "gun_sonu", input: { baslangic: d.date } }, {
    ctx: { base: "", now: NOW, user: { id: 1, role: "admin" as const } } as ReadToolContext,
    onError: (n, e) => assert.fail(`${n}: ${String(e)}`),
  });
  const raw = String(r.content);
  return { raw, day: (JSON.parse(raw) as { gunSonlari: Record<string, Json>[] }).gunSonlari[0] };
}

test("asistan gun_sonu: nakit iade kasa sayımında, kalemler olması gerekene toplanır; iade özeti ve net ciro ayrı", async () => {
  const d = oku(GOVDE);
  const { day } = await gunSonu(d.iadeler);
  const k = day.kasaSayimi;
  assert.equal(k.oncekiGunNakitIadesi, 112.3);
  // Kasanın dökümü olması gerekene toplanır: açılış + nakit satış + giren − harcama − teslim − nakit iade
  const sum = Math.round((k.acilis + k.nakitSatis + k.girenNakit - k.harcama - k.teslim - k.oncekiGunNakitIadesi) * 100) / 100;
  assert.equal(sum, k.olmasiGerekenNakit);
  assert.equal(k.olmasiGerekenNakit, 1587.7);
  const i = day.oncekiGunIadeleri;
  assert.equal(i.belgeSayisi, 3);
  assert.equal(i.toplam, 250);
  assert.equal(i.nakit, 112.3);
  assert.equal(i.netCiro, 3294);
  assert.deepEqual(
    i.yollar.map((y: { tur: string; tutar: number }) => [y.tur, y.tutar]),
    [
      ["nakit", 112.3],
      ["kart", 137.7],
    ],
  );
  assert.deepEqual(i.kdv, [
    { oran: 10, matrah: 102.09, kdv: 10.21 },
    { oran: 20, matrah: 114.75, kdv: 22.95 },
  ]);
  assert.deepEqual(i.belgeler[0], { no: "R-000001", asilFisGunu: "2026-10-23", neden: "Beden, ebat ya da renk uymadı", sureDisi: false, tutar: 80 });
  // Ciro alanları değişmez
  assert.equal(day.zToplam, 3544);
});

test("asistan gun_sonu: iadesiz gün (kafe) yanıtı bugünkü gibi; okunamayan blok durum cümlesiyle", async () => {
  const kafe = await gunSonu(undefined);
  assert.doesNotMatch(kafe.raw, /iade/i);
  assert.deepEqual(Object.keys(kafe.day.kasaSayimi), ["acilis", "acilisFarki", "nakitSatis", "girenNakit", "harcama", "teslim", "olmasiGerekenNakit", "sayilanNakit", "kasaFarki", "durum"]);
  const bozuk = await gunSonu("okunamadi");
  assert.deepEqual(bozuk.day.oncekiGunIadeleri, { durum: "okunamadı", not: IADELER_OKUNAMADI_TEXT });
  assert.equal("oncekiGunNakitIadesi" in bozuk.day.kasaSayimi, false);
  // Okuyucu: saklı sütunun bloğu ya da işareti; kafede alan yok
  const loader = read("src/server/data/asilpos-day-end.ts");
  assert.match(loader, /iadeler: s\.posDayReports\.iadeler,/);
  assert.match(loader, /\.\.\.\(iadeler \? \{ iadeler \} : \{\}\),/);
});

// ─── 2. Muhasebe paketi ───────────────────────────────────────────────────────

function pkg(over: Partial<PackageData> = {}): PackageData {
  return {
    month: "2026-10",
    scope: "Bütün şubeler",
    createdAt: new Date("2026-11-01T09:00:00Z"),
    closed: null,
    invoices: [],
    expenses: [],
    cash: [{ date: "2026-10-26", branch: "Marina", zNo: "42", zTotal: 3544, cash: 465, card: 3079, mealCard: 0, online: 0, other: 0, cashOut: 432.3, cashDiff: 0, okcZNo: null, okcTotal: null, okcVat: null }],
    vat: [],
    fixed: [],
    ...over,
  };
}

test("muhasebe paketi: önceki gün iadeleri ayrı sekmede (sayı, toplam, nakit, KDV); iadesiz pakette sekme yok", () => {
  const kafe = buildPackageWorkbook(pkg());
  assert.deepEqual(
    kafe.worksheets.map((w) => w.name),
    ["Özet", "Faturalar", "Harcamalar", "Kasa raporları", "Z KDV dökümü", "Sabit giderler"],
  );
  const wb = buildPackageWorkbook(
    pkg({ iadeler: [{ date: "2026-10-26", branch: "Marina", count: 3, total: 250, cash: 112.3, vat: 33.16, vatText: "KDV %10: matrah 102,09 ₺ · KDV 10,21 ₺; KDV %20: matrah 114,75 ₺ · KDV 22,95 ₺" }] }),
  );
  assert.deepEqual(
    wb.worksheets.map((w) => w.name),
    ["Özet", "Faturalar", "Harcamalar", "Kasa raporları", "Önceki gün iadeleri", "Z KDV dökümü", "Sabit giderler"],
  );
  const ws = wb.getWorksheet("Önceki gün iadeleri")!;
  const row = ws.getRow(4);
  assert.equal(row.getCell(2).value, "Marina");
  assert.deepEqual([3, 4, 5, 6].map((c) => row.getCell(c).value), [3, 250, 112.3, 33.16]);
  const texts: string[] = [];
  ws.eachRow((r) => texts.push(String(r.getCell(1).value)));
  assert.ok(texts.includes("TOPLAM"), texts.join(" | "));
  assert.ok(texts.includes(IADE_PACKAGE_NOTE), texts.join(" | "));
  // Sunucunun yükleyicisi yalnız iade varken alanı koyar (kafenin paketi bugünkü gibi)
  const loader = read("src/server/muhasebe/paket.ts");
  assert.match(loader, /\.\.\.\(iadeler\.length \? \{ iadeler \} : \{\}\),/);
});

// ─── 3. Kasa raporu formu: Kasadan çıkanlar boşken ────────────────────────────

test("form: Kasadan çıkanlar boşken Gün içinde çıkan boş kalır, AsilPOS harcama + teslim + iadeyle doldurur (fark kasanınki)", () => {
  const d = oku(GOVDE);
  const day = asilposDayOf(d.z, RECEIVED, ANA_PARA_BICIMI, d.offDevice ?? null, d.okc ?? null, d.iadeler);
  // Satır yok: alan boş (iade tek başına yazılmaz)
  assert.equal(formOutsAuto(0, 0, day.till), null);
  const plan = prefillPlan(day.prefill, { cashOut: "" });
  assert.deepEqual(
    plan.fill.filter((f) => f.field === "cashOut").map((f) => f.text),
    ["432,3"],
  );
  assert.equal(plan.differs.some((f) => f.field === "cashOut"), false);
  // Eski davranış (iade alanı doldururdu): AsilPOS'un değeri "farklı" kalır, olması gereken kasanınkinden ayrılırdı
  assert.ok(prefillPlan(day.prefill, { cashOut: "112,3" }).differs.some((f) => f.field === "cashOut"));
  const v = day.prefill.values;
  const n = (k: keyof typeof v) => Number(v[k]?.value ?? 0);
  const f: CashReportFields = {
    date: d.date,
    zNo: "1",
    receipts: 0,
    zTotal: n("zTotal"),
    cash: n("cash"),
    card: n("card"),
    mealCard: n("mealCard"),
    online: n("online"),
    other: n("other"),
    openingCash: n("openingCash"),
    cashIn: n("cashIn"),
    cashOut: n("cashOut"),
    cashOutNote: null,
    countedCash: n("countedCash"),
    handedOver: 0,
    bankPos: null,
    offRevenue: null,
    discounts: null,
    note: null,
  };
  assert.equal(computeCash(f).expectedCash, d.z.expectedCash);
  assert.equal(computeCash(f).cashDiff, 0);
  // Satır varken iade eklenir; iadesiz günde (kafe) satırların toplamı aynen, satır yoksa boş (bugünkü gibi)
  assert.equal(formOutsAuto(2, 320, day.till), 432.3);
  assert.equal(formOutsAuto(2, 320, { spent: 120, handed: 200 }), 320);
  assert.equal(formOutsAuto(0, 0, { spent: 120, handed: 200 }), null);
  assert.equal(formOutsAuto(2, 320, null), formOutsTotal(320, null));
  // Form ilk değeri ve sayfa yenilenince izlenen değeri bu yardımcıyla yazar; "Yaz" yalnız satır varken
  const form = read("src/app/panel/kasa/cash-form.tsx");
  assert.match(form, /const outsAuto = formOutsAuto\(outs\.length, cashOutsTotal\(outs\), till\);/);
  assert.match(form, /cashOut: outsAuto !== null \? input\(outsAuto\) : "",/);
  assert.match(form, /const autoOut = formOutsAuto\(cashOuts\.length, outsTotal, asilpos\?\.till\);/);
  assert.match(form, /cashOut: autoOut !== null \? input\(autoOut\) : ""/);
  assert.match(form, /\{cashOuts\.length > 0 && \(cashOutValue === null \|\| Math\.abs\(cashOutValue - outsAuto\) >= 0\.005\) \? \(/);
});

// ─── 4. Okunamayan blok ───────────────────────────────────────────────────────

test("okunamayan blok: gün okunur, nedeni sonuçta; otomatik raporun notu ve gün sonu e-postası söyler (kafede yok)", () => {
  const body = withIadeler((b) => ({ ...b, total: 250.01 }));
  const r = quiet(() => parsePosDay(body, NOW));
  assert.ok(r.ok, "gün okunur");
  assert.equal(r.data.iadeler, undefined);
  assert.equal(r.iadelerOkunamadi, "payments: custom");
  // Geçerli blokta ve kafede alan yok
  const ok = parsePosDay(GOVDE, NOW);
  assert.ok(ok.ok && !("iadelerOkunamadi" in ok));
  const kafe = parsePosDay(read("tests/fixtures/asilpos-gun.golden.json"), NOW);
  assert.ok(kafe.ok && !("iadelerOkunamadi" in kafe));
  // Saklı işaret blok sayılmaz
  assert.equal(iadelerOf({ okunamadi: "payments: custom" }), null);
  assert.equal(iadelerOkunamadiOf({ okunamadi: "payments: custom" }), "payments: custom");
  assert.equal(iadelerOkunamadiOf(oku(GOVDE).iadeler), null);
  assert.equal(iadelerOkunamadiOf(null), null);

  const d = r.data;
  const plain = autoValuesOf(d.date, d.z, { count: 0, total: 0, note: null }, null, ANA_PARA_BICIMI, {});
  const flagged = autoValuesOf(d.date, d.z, { count: 0, total: 0, note: null }, null, ANA_PARA_BICIMI, {}, 0, true);
  const plainNote = typeof plain.note === "string" ? plain.note : "";
  const note = typeof flagged.note === "string" ? flagged.note : "";
  assert.ok(!plainNote.includes("iade"), plainNote);
  assert.ok(note.includes(IADELER_OKUNAMADI_TEXT), note);
  // Rakamlar aynı (iade düşülemedi); personelin notunda da cümle kalır, rakam yok (kör kasa)
  assert.equal(flagged.cashOut, plain.cashOut);
  assert.ok(blindNote(note)?.includes(IADELER_OKUNAMADI_TEXT));
  assert.ok(staffAutoNote(note, { bankPos: 1, okcTotal: 1 })?.includes(IADELER_OKUNAMADI_TEXT));
  assert.doesNotMatch(IADELER_OKUNAMADI_TEXT, /\d/);

  const mail = (o: Partial<DayEndMail>) =>
    sp(
      renderDayEnd({
        branchName: "Marina",
        date: d.date,
        para: ANA_PARA_BICIMI,
        z: d.z,
        payments: d.payments,
        ikram: [],
        values: flagged,
        missing: [],
        report: "auto",
        corrected: false,
        yesterday: { date: "2026-10-25", zTotal: null },
        lastWeek: { date: "2026-10-19", zTotal: null },
        online: null,
        link: "https://ornek/panel/kasa",
        ...o,
      }).text,
    );
  const t = mail({ iadelerOkunamadi: true });
  assert.ok(t.includes(IADELER_OKUNAMADI_BASLIGI), t);
  assert.ok(t.includes("AsilPOS'ta olması gereken") && t.includes("1.587,70 ₺"), t);
  const yok = mail({ values: plain });
  assert.ok(!yok.includes(IADELER_OKUNAMADI_BASLIGI) && !/iade/i.test(yok), yok);
  // Sunucu: işaret saklanır, işlem geçmişine düşer, otomatik rapor ve e-posta onu okur
  const ingest = read("src/server/asilpos/ingest.ts");
  assert.match(ingest, /iadeler: day\.iadeler \?\? \(opts\.iadelerOkunamadi !== undefined \? \{ okunamadi: opts\.iadelerOkunamadi \} : null\),/);
  assert.match(ingest, /action: "Önceki gün iadeleri okunamadı \(AsilPOS\)"/);
  assert.match(ingest, /storePosDay\(db, parsed\.data, now, expected, parsed\.iadelerOkunamadi !== undefined/);
  const gun = read("src/server/asilpos/gun-sonu.ts");
  // P12: notun para biçimi günün şubesininki (day.para), mobil para yalnız şubede açıkken
  assert.match(gun, /carry, day\.para, device, iade, day\.iadelerOkunamadi, day\.mobilPara \? day\.payments : null\);/);
  assert.match(gun, /\.\.\.\(day\.iadelerOkunamadi \? \{ iadelerOkunamadi: true \} : \{\}\),/);
});

// ─── 5. Kesik belge listesi ───────────────────────────────────────────────────

test("iadeler: kasa listeyi erken de kesebilir (liste sayıdan kısa): belgelerin toplamı yalnız toplamı aşamaz; liste sayıdan uzun olamaz", () => {
  const b = oku(GOVDE).iadeler!;
  // Bayt bütçesiyle 2 belgeye kesilmiş liste (sayı 3): geçer
  const kesik: PosIadeler = { ...b, docs: b.docs.slice(0, 2) };
  assert.ok(kesik.docs.length < IADE_DOCS_MAX);
  assert.equal(iadeTutarsizligi(kesik), null);
  assert.equal(quiet(() => oku(withIadeler((x) => ({ ...x, docs: (x.docs as unknown[]).slice(0, 2) })))).iadeler?.docs.length, 2);
  // Kesik listenin toplamı toplamı aşarsa tutmaz
  assert.equal(iadeTutarsizligi({ ...kesik, docs: [{ ...b.docs[0], total: 260 }] }), "docs");
  // Liste sayıdan uzunsa tutmaz; tam listede toplam eşit olmalı
  assert.equal(iadeTutarsizligi({ ...b, count: 2 }), "count");
  assert.equal(iadeTutarsizligi({ ...b, docs: [...b.docs.slice(0, 2), { ...b.docs[2], total: 100 }] }), "docs");
  assert.equal(iadeTutarsizligi(b), null);
});

// ─── 6. Tarayıcıya giden AsilPOS günü ─────────────────────────────────────────

test("tarayıcıya giden AsilPOS gününde iade bloğu yok (form yalnız till.iade'yi kullanır); raporun eklerinde belgesiz özet", () => {
  const d = oku(GOVDE);
  const day = asilposDayOf(d.z, RECEIVED, ANA_PARA_BICIMI, d.offDevice ?? null, d.okc ?? null, d.iadeler);
  assert.ok("iadeler" in day);
  const form = formAsilposDay(day);
  assert.equal("iadeler" in form, false);
  assert.deepEqual(form.till, { spent: 120, handed: 200, iade: 112.3 });
  assert.deepEqual(form.prefill, day.prefill);
  assert.doesNotMatch(JSON.stringify(form), /payments|R-000001|Latte|Kredi kartı/);
  // İadesiz gün (kafe) aynen döner; null da
  const kafe = asilposDayOf(d.z, RECEIVED, ANA_PARA_BICIMI, null, null, null);
  assert.equal(formAsilposDay(kafe), kafe);
  assert.equal(formAsilposDay(null), null);
  // Ekler (ay görünümü ve WhatsApp metni tarayıcıya da gider): belgesiz özet, metin aynı
  const ozet = iadeOzetiOf(d.iadeler!);
  assert.equal("docs" in ozet, false);
  assert.deepEqual(iadeTextLines(ozet, d.z.zTotal, ANA_PARA_BICIMI), iadeTextLines(d.iadeler, d.z.zTotal, ANA_PARA_BICIMI));
  assert.match(read("src/server/data/cash-photos.ts"), /\.\.\.\(iadeler \? \{ iadeler: iadeOzetiOf\(iadeler\) \} : \{\}\),/);
  // İstemci bileşenlerine giden günler formAsilposDay'den geçer: Kasa raporu formu, geç rapor, Onaylar kartı
  const page = read("src/app/panel/kasa/page.tsx");
  assert.match(page, /asilpos=\{formAsilposDay\(blind && asilposState\.day \? blindAsilposDay\(asilposState\.day\) : asilposState\.day\)\}/);
  assert.match(page, /asilpos=\{formAsilposDay\(asilposState\.day\)\}/);
  assert.doesNotMatch(page, /asilpos=\{asilposState\.day\}/);
  assert.match(read("src/server/data/cash-late.ts"), /day: formAsilposDay\(asilpos\.day\),/);
});
