// Yabancı para birimli şubenin kalan dört işi (docs/PARA-BICIMI.md): fotoğraf okuma isteminin para işareti şubenin para
// biriminden; sesli okunuşta para adları tablodan; "fazla/az" yardımcısı tek; "AsilPOS'tan doldur" mobil paralı şubede mobil
// parayı otomatik raporun kuralıyla doldurur. Türkiye'nin çıktısı bayt bayt aynı (istem SHA-256 ile sabit; ön doldurma
// mobil parasız şubede anahtarsız). Kural para biriminin ve şubenin profilinden; ülke ya da para birimi sabiti yok.
// Veritabanıyla: tests/asilpos-doldur-mobil-db.test.ts.
// Çalıştırma: npx tsx --test tests/para-artiklari.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { PosDayZ, PosPayment } from "../src/lib/asilpos/day";
import { autoMobileOf } from "../src/lib/asilpos/gun-sonu";
import { asilposDayOf, asilposPrefill } from "../src/lib/asilpos/prefill";
import { paraBicimi } from "../src/lib/format";
import { moreLess } from "../src/lib/okc-z";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { prefillPlan } from "../src/lib/photo-read/kasa";
import { SYSTEM, systemFor } from "../src/lib/photo-read/prompts";
import { ANA_PARA_BIRIMI, PARA_BIRIMI_GRUP_ADI, PARA_BIRIMLERI } from "../src/lib/sube-tipi";
import { paraOkunur } from "../src/server/asistan-ses/bicim";
import { yalinKaynak } from "./helpers/yalin-kaynak";

const TL_IZI = /₺|\bTL\b/;
/** Ana para birimi dışındaki her tanınan para birimi (bugün KES); tablodan, sabit yazılmadan */
const YABANCI = PARA_BIRIMLERI.filter((p) => p !== ANA_PARA_BIRIMI);
const kaynak = (f: string) => (/\.tsx?$/.test(f) ? yalinKaynak(f) : readFileSync(f, "utf8"));

// ---------------------------------------------------------------- Fotoğraf okuma istemi

/** Türk lirası isteminin bu işten önceki hâli (SHA-256, 1329 karakter): Türkiye şubesinin istemi bayt bayt aynı kalır */
const SYSTEM_SHA = "202a50b28c637a1159e3cabaf91c5577fa2e2b74b4ac24ac2ff130a4202c3e5f";

test("fotoğraf istemi: ana para biriminde bugünkü metnin kendisi (bayt bayt)", () => {
  assert.equal(createHash("sha256").update(SYSTEM).digest("hex"), SYSTEM_SHA);
  assert.equal(systemFor(ANA_PARA_BICIMI), SYSTEM);
  assert.equal(systemFor(paraBicimi(ANA_PARA_BIRIMI)), SYSTEM);
});

test("fotoğraf istemi: yabancı para biriminde Türk lirası işareti yok, şubenin para biriminin işareti var; gerisi aynı", () => {
  assert.ok(YABANCI.length > 0);
  const satir = (s: string) => s.split("\n").filter((l) => !l.includes("trailing"));
  for (const birim of YABANCI) {
    const istem = systemFor(paraBicimi(birim));
    assert.doesNotMatch(istem, TL_IZI, birim);
    assert.ok(istem.includes(`"${birim}"`), birim);
    assert.deepEqual(satir(istem), satir(SYSTEM), `${birim}: yalnız para işaretinin cümlesi değişir`);
  }
  // Tanınmayan para biriminde Türk lirası varsayılmaz
  assert.doesNotMatch(systemFor(paraBicimi("XYZ")), TL_IZI);
});

test("fotoğraf okuması istemi ve normalleştirmeyi şubenin parasıyla kurar (sabit Türk lirası yok)", () => {
  const read = kaynak("src/server/photo-read/read.ts");
  assert.doesNotMatch(read, /ANA_PARA_BICIMI/);
  assert.doesNotMatch(read, /system: SYSTEM\b/);
  assert.doesNotMatch(kaynak("src/server/photo-read/asilpos.ts"), /system: SYSTEM\b/);
});

// ---------------------------------------------------------------- Sesli okunuş

test("sesli okunuş: ana para birimi dışındaki para biriminin adı tablodan; Türk lirası işaretiyle", () => {
  for (const birim of YABANCI) {
    const para = paraBicimi(birim);
    assert.equal(paraOkunur(5_260, para), para.money(5_260).replace(/\u00a0/g, " ").replace(para.simge, PARA_BIRIMI_GRUP_ADI[birim]), birim);
  }
  assert.equal(paraOkunur(5_260, paraBicimi("KES")), "5.260 Kenya şilini", "P8'deki okunuş aynı");
  assert.equal(paraOkunur(12_450.5, ANA_PARA_BICIMI), "12.450,50 ₺");
  assert.equal(paraOkunur(5_260, paraBicimi("XYZ")), "—");
  const bicim = kaynak("src/server/asistan-ses/bicim.ts");
  for (const birim of YABANCI) assert.ok(!bicim.includes(birim) && !bicim.includes(PARA_BIRIMI_GRUP_ADI[birim]), `bicim.ts'te ${birim} sabiti yok`);
});

// ---------------------------------------------------------------- Fark sözcüğü

const libDosyalari = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? libDosyalari(p) : /\.tsx?$/.test(f) ? [p] : [];
  });

test("fazla/az yardımcısı tek: tanımı bir yerde, çıktısı aynı", () => {
  const tanimlar = libDosyalari("src").filter((f) => /const moreLess\b|function moreLess\b/.test(kaynak(f)));
  assert.deepEqual(tanimlar, [join("src", "lib", "okc-z.ts")]);
  assert.equal(moreLess(120.5, ANA_PARA_BICIMI), `${ANA_PARA_BICIMI.money(120.5)} fazla`);
  assert.equal(moreLess(-30, ANA_PARA_BICIMI), `${ANA_PARA_BICIMI.money(30)} az`);
  assert.equal(moreLess(0, ANA_PARA_BICIMI), `${ANA_PARA_BICIMI.money(0)} az`);
  assert.equal(moreLess(-1_200, paraBicimi("KES")), `${paraBicimi("KES").money(1_200)} az`);
});

// ---------------------------------------------------------------- "AsilPOS'tan doldur" ve mobil para

const Z: PosDayZ = {
  zNo: 14,
  receipts: 63,
  zTotal: 20_000,
  cash: 12_000,
  card: 5_000,
  mealCard: 0,
  online: 0,
  other: 3_000,
  offRevenue: 250,
  discounts: 100,
  openingCash: 1_500,
  cashOut: 450,
  countedCash: 9_350,
  handedOver: 5_000,
  cashDiff: 0,
  cashIn: 1_300,
  expectedCash: 9_350,
};
const PAYMENTS: PosPayment[] = [
  { name: "Nakit", zField: "cash", channel: null, count: 30, amount: 12_000, kind: "nakit" },
  { name: "Kart", zField: "card", channel: null, count: 20, amount: 5_000, kind: "kart" },
  { name: "M-Pesa", zField: "other", channel: null, count: 9, amount: 2_500, kind: "mobil" },
  { name: "Havale", zField: "other", channel: null, count: 1, amount: 500, kind: "havale" },
];
const AT = "2026-11-22T00:30:00.000Z";

test("AsilPOS'tan doldur: mobil parası olmayan şubede bugünkü gibi (mobileMoney anahtarı yok, nesneler aynı)", () => {
  const bugun = asilposPrefill(Z, ANA_PARA_BICIMI);
  assert.ok(!("mobileMoney" in bugun.values));
  assert.deepEqual(asilposPrefill(Z, ANA_PARA_BICIMI, 0, null), bugun);
  assert.deepEqual(asilposDayOf(Z, AT, ANA_PARA_BICIMI, null, null, null, null), asilposDayOf(Z, AT, ANA_PARA_BICIMI, null, null, null));
});

test("AsilPOS'tan doldur: mobil paralı şubede mobil para otomatik raporun kuralıyla (autoMobileOf) dolar", () => {
  for (const birim of PARA_BIRIMLERI) {
    const para = paraBicimi(birim);
    const p = asilposPrefill(Z, para, 0, PAYMENTS);
    assert.deepEqual(p.values.mobileMoney, { value: autoMobileOf(PAYMENTS, Z.other, para).value, confidence: "high" }, birim);
    assert.equal(p.values.mobileMoney?.value, 2_500);
    // Mobil ödeme yoksa 0 (otomatik raporun değeri gibi)
    assert.equal(asilposPrefill(Z, para, 0, PAYMENTS.filter((x) => x.kind !== "mobil")).values.mobileMoney?.value, 0);
    // Gün özeti de taşır; form boş alanı doldurur, yazılmış farklı değere öneri çıkar
    const day = asilposDayOf(Z, AT, para, null, null, null, PAYMENTS);
    assert.equal(day.prefill.values.mobileMoney?.value, 2_500);
    assert.deepEqual(prefillPlan(day.prefill, { mobileMoney: "" }).fill, [{ field: "mobileMoney", text: "2500", warn: null }]);
    assert.deepEqual(prefillPlan(day.prefill, { mobileMoney: "2000" }).differs, [{ field: "mobileMoney", photo: 2_500, text: "2500" }]);
  }
});

test("AsilPOS'tan doldur: mobil para Diğer'i aşarsa doldurulmaz, bant nedenini şubenin parasıyla söyler", () => {
  for (const birim of YABANCI) {
    const para = paraBicimi(birim);
    const p = asilposPrefill({ ...Z, other: 2_000 }, para, 0, PAYMENTS);
    assert.ok(!("mobileMoney" in p.values), birim);
    const not = autoMobileOf(PAYMENTS, 2_000, para).note;
    assert.ok(not);
    assert.ok(p.checks.some((c) => c.level === "info" && c.text === not), birim);
    assert.ok(p.checks.every((c) => !TL_IZI.test(c.text)), birim);
  }
});

test("AsilPOS'tan doldur: mobil para alanı çizilmeyen formda (özelliği kapalı şube) doldurulmaz, farklı sayılmaz, bantta sayılmaz", async () => {
  const { cizilenAlanlar } = await import("../src/lib/photo-read/kasa");
  const ALANLAR = ["zTotal", "cash", "other", "mobileMoney"] as const;
  assert.deepEqual(cizilenAlanlar(ALANLAR, true), [...ALANLAR]);
  assert.deepEqual(cizilenAlanlar(ALANLAR, false), ["zTotal", "cash", "other"]);
  const bos = (alanlar: readonly string[], deger = "") => Object.fromEntries(alanlar.map((f) => [f, deger]));
  for (const birim of YABANCI) {
    const day = asilposDayOf(Z, AT, paraBicimi(birim), null, null, null, PAYMENTS);
    // Alan çizilince bugünkü gibi
    assert.ok(prefillPlan(day.prefill, bos(cizilenAlanlar(ALANLAR, true))).fill.some((f) => f.field === "mobileMoney"), birim);
    // Çizilmeyince ne dolar ne farklı sayılır
    const gizli = prefillPlan(day.prefill, bos(cizilenAlanlar(ALANLAR, false)));
    assert.ok(gizli.fill.every((f) => f.field !== "mobileMoney"), birim);
    const yazili = prefillPlan(day.prefill, { ...bos(cizilenAlanlar(ALANLAR, false), "1"), mobileMoney: "1" });
    assert.ok(yazili.differs.some((f) => f.field === "mobileMoney"), "anahtar verilirse farklı sayılırdı");
    assert.ok(prefillPlan(day.prefill, bos(cizilenAlanlar(ALANLAR, false), "1")).differs.every((f) => f.field !== "mobileMoney"), birim);
  }
  // Form: ön doldurmanın, "AsilPOS'tan doldur"un ve bandın alan listesi çizilen alanlardan (mobil para yalnız mobilPara iken)
  const form = kaynak("src/app/panel/kasa/cash-form.tsx");
  assert.equal([...form.matchAll(/MARK_FIELDS\.(?:map|filter)\(/g)].length, 0, "alan listesi doğrudan MARK_FIELDS'tan kurulmaz");
  assert.match(form, /const markFields = cizilenAlanlar\(MARK_FIELDS, mobilPara\);/);
  assert.match(form, /function withAsilpos\(v: Values, asilpos: AsilposDay \| null, mode: "fill" \| "compare", para: ParaBicimi, markFields: readonly MarkField\[\](?:, dil: Dil)?\)/);
  assert.equal([...form.matchAll(/withAsilpos\([^;]*, para, markFields\)/g)].length, 3);
  assert.equal([...form.matchAll(/markFields\.(?:map|filter)\(/g)].length, 4, "withAsilpos, fillFromAsilpos, bandın iki sayımı");
});

test("fiş okumasının denetim metinleri şubenin parasıyla; Türk lirasında bugünkü metin", async () => {
  const { LARGE_RECEIPT, normalizeReceipt } = await import("../src/lib/photo-read/receipt");
  const { ReceiptRaw } = await import("../src/lib/photo-read/schemas");
  const fis = ReceiptRaw.parse(JSON.parse(kaynak("tests/fixtures/foto/fis-soluk.json")).json);
  const ctx = { day: "2026-10-21", categories: [], recent: [{ date: "2026-10-21", amount: fis.total.value!, store: "Migros", receiptNo: null }], staff: false };
  const buyuk = { ...fis, total: { ...fis.total, text: "*25.000,00", value: 25_000 }, items: [] };
  const metinler = (r: { ok: boolean; checks?: { text: string }[] }) => (r.ok && r.checks ? r.checks.map((c) => c.text) : []);
  // Türk lirası: para verilmeyen çağrının (bugün) metinleri bayt bayt aynı
  const bugun = [...metinler(normalizeReceipt(fis, ctx, ANA_PARA_BICIMI)), ...metinler(normalizeReceipt(buyuk, ctx, ANA_PARA_BICIMI))];
  assert.ok(bugun.some((t) => t.includes("₺")));
  assert.ok(bugun.some((t) => t.replace(/ /g, " ") === "Tutar alışılmadık büyük (25.000 ₺); fişle karşılaştırın."));
  for (const birim of YABANCI) {
    const para = paraBicimi(birim);
    // Sınır fişin parasında: liranın sınırını aşan tutar burada olağan, kendi sınırını aşan söylenir
    assert.ok(!metinler(normalizeReceipt(buyuk, ctx, para)).some((t) => t.startsWith("Tutar alışılmadık büyük")), birim);
    const asan = LARGE_RECEIPT[birim] + 5_000;
    const yabanciBuyuk = { ...buyuk, total: { ...buyuk.total, text: String(asan), value: asan } };
    const yabanci = [...metinler(normalizeReceipt(fis, ctx, para)), ...metinler(normalizeReceipt(yabanciBuyuk, ctx, para))];
    assert.equal(yabanci.length, bugun.length, birim);
    assert.ok(yabanci.every((t) => !TL_IZI.test(t)), `${birim}: ${yabanci.join(" | ")}`);
    assert.ok(yabanci.some((t) => t.includes(para.simge)), birim);
  }
  // Okuyucu fişi okunan şubenin parasıyla normalleştirir
  assert.match(kaynak("src/server/photo-read/read.ts"), /normalizeReceipt\(res\.data, \{ day: input\.day, categories, recent, staff \}, para\)/);
  assert.doesNotMatch(kaynak("src/lib/photo-read/receipt.ts"), /(?<![.\w])money\(/, "Türk lirası biçimleyicisi doğrudan çağrılmaz");
});
