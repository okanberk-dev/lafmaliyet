// Banka POS Z'sinin ÖZET bölümündeki "TOPLAM KDV" (27 Kasım gözlemi: okunmadı, "fotoğrafta yok"; fotoğraf AsilPOS'tan
// "farklı" çıktı). İstemler (OKC_TASK, OKC_SHORT_TASK) satırı adıyla söyler, kümülatifini (KÜM. TOPLAM KDV) dışarıda
// bırakır; sentetik görselin (scripts/foto-eval/make-images.py yazarkasa-z-ozet.jpg) kayıtlı yanıtı AI_REPLAY'de ölçüsüyle
// seçilir ve okuma kodu ondan günün KDV'sini doğrular. Canlı ölçüm scripts/foto-eval'in "yazarkasa-z-ozet…"
// durumlarıyla (anahtar ister). Yazarkasa doldurma kapısı kapalı kalır.
// Gözlemin belirtisi ("Yazarkasa KDV: fotoğrafta yok", fotoğraf "farklı") AsilPOS günü karşılaştırmasından çıkar
// (src/lib/asilpos/foto.ts asilposPhotoCheck): o satır totalVat'a değil oran dökümüne (kdvGroups) bakar. Sondaki testler
// bunu sabitler: oranlar okunduysa "uyumlu"; kâğıt oran satırı basmıyorsa (yazarkasa-z-ozet-oransiz.jpg) TOPLAM KDV
// okunsa da bugün "fark" (kalan iş: docs/FOTOGRAF.md § 8).
// Çalıştırma: npx tsx --test tests/okc-ozet-kdv.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { asilposPhotoCheck, type AsilposPhotoReport } from "../src/lib/asilpos/foto";
import type { PosOkc } from "../src/lib/asilpos/day";
import { OKC_PREFILL_ENABLED } from "../src/lib/okc-z";
import { cheapReadingProblems } from "../src/lib/photo-read/asilpos-read";
import { normalizeOkc } from "../src/lib/photo-read/okc";
import { OKC_SHORT_TASK, OKC_TASK } from "../src/lib/photo-read/prompts";
import { KasaOkcRaw, type KasaOkc } from "../src/lib/photo-read/schemas";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { replayAnswer } from "../src/server/ai/replay";

const DAY = "2026-11-27";
/** make-images.py'nin yazarkasa-z-ozet.jpg'sinin ölçüsü (1600 px'e küçültülmüş; replay.ts IMAGES) */
const OZET = { width: 864, height: 1283 };
/** Aynı kâğıdın oran satırı basmayan hâli (yazarkasa-z-ozet-oransiz.jpg): KDV yalnız ÖZET'te TOPLAM KDV */
const ORANSIZ = { width: 864, height: 998 };
const ORANSIZ_DAY = "2026-11-28";
/** Öbür deneme görsellerinin ölçüleri: ÖZET'li görseller bunlardan biriyle karışmamalı (pavo-detayli-z.jpg 864x1247) */
const OTHER_SIZES = ["864x1390", "768x965", "864x1069", "864x862", "731x1600", "864x1247", "864x891", "668x1600", "864x962", "864x855", "864x1033", "517x1600", "930x867"];
const plain = (v: string) => v.replace(/[\u00a0\u202f]/g, " ");

const line = (task: string, start: string) => task.split("\n").find((l) => l.startsWith(start)) ?? "";

test("güçlü istem: günün KDV'si TOPKDV ya da ÖZET'teki TOPLAM KDV; KÜM. TOPLAM KDV kümülatiftir", () => {
  const task = OKC_TASK(DAY);
  const vat = line(task, "- totalVat:");
  assert.match(vat, /TOPKDV \/ MALİ VERİ TOPKDV/, "eski satır yerinde");
  assert.match(vat, /TOPLAM KDV in the ÖZET section/);
  assert.match(vat, /Never KÜM\. TOPKDV, KÜMKDV or KÜM\. TOPLAM KDV/);
  assert.match(line(task, "- cumulativeTotal, cumulativeVat:"), /KÜM\. TOPLAM KDV/, "kümülatifin adı kümülatif alana gider");
  assert.match(line(task, "- kdvGroups:"), /pair them by rate/, "ayrı bloklardaki oran satırları eşleşir");
  // İstemde örnek tutar yok: görseldeki rakamı istemden kopyalayamaz
  assert.doesNotMatch(vat, /\d,\d\d/);
});

test("ucuz istem: TOPLAM KDV (ÖZET), kümülatif yasağı ve oran eşleştirme; hâlâ güçlününkünün yarısından kısa", () => {
  const short = OKC_SHORT_TASK(DAY);
  assert.match(line(short, "- kdvGroups:"), /totalVat: TOPKDV or TOPLAM KDV \(ÖZET section\), never a KÜM\. line\./);
  // AsilPOS gününde ilk okumayı ucuz model yapar ve karşılaştırma oran dökümüne bakar: eşleştirme cümlesi onda da var
  assert.match(line(short, "- kdvGroups:"), /rate lines may be in separate blocks \(%10 TOPLAM \/ %10 KDV\): pair by rate\./);
  assert.ok(short.length * 2 < OKC_TASK(DAY).length, `${short.length} / ${OKC_TASK(DAY).length}`);
});

test("şema: alan açıklamaları istemle aynı etiketleri sayar (şema yazarkasa isteğinde görevin ardından metin olarak gider)", () => {
  assert.equal(KasaOkcRaw.shape.totalVat.description, "Daily TOPKDV / MALİ VERİ TOPKDV / TOPLAM KDV (ÖZET); not cumulative");
  assert.equal(KasaOkcRaw.shape.cumulativeVat.description, "KÜM. TOPKDV / KÜMKDV / KÜM. TOPLAM KDV");
});

test("kayıtlı yanıt: ÖZET'li görsel ölçüsüyle seçilir; öbür görsellerin ölçüsü başka", () => {
  assert.ok(!OTHER_SIZES.includes(`${OZET.width}x${OZET.height}`));
  const rec = replayAnswer("kasa-okc", OZET);
  const fixture = JSON.parse(readFileSync(join(process.cwd(), "tests", "fixtures", "foto", "okc-ozet.json"), "utf8")) as { json: unknown };
  assert.deepEqual(rec.json, fixture.json);
  // Varsayılan yazarkasa Z'si (yazarkasa-z.jpg) ve tanınmayan ölçü değişmedi
  assert.equal((replayAnswer("kasa-okc", { width: 731, height: 1600 }).json as { zNo: { text: string } }).zNo.text, "0188");
  assert.equal((replayAnswer("kasa-okc", { width: 864, height: 1247 }).json as { zNo: { text: string } }).zNo.text, "0188");
  // Mali Z, öbür bölümlere okutulunca öyle tanınır
  const doc = (a: ReturnType<typeof replayAnswer>) => (a.json as { documentType: string }).documentType;
  assert.equal(doc(replayAnswer("kasa-z", OZET)), "fiscal_z_report");
  assert.equal(doc(replayAnswer("kasa-pos", OZET)), "fiscal_z_report");
  assert.equal(doc(replayAnswer("fis", OZET)), "z_report");
});

test("kayıtlı yanıt: oran satırı basmayan ÖZET'li görsel kendi yanıtını alır (oran dökümü boş, TOPLAM KDV okunmuş)", () => {
  const size = `${ORANSIZ.width}x${ORANSIZ.height}`;
  assert.ok(!OTHER_SIZES.includes(size) && size !== `${OZET.width}x${OZET.height}`);
  const rec = replayAnswer("kasa-okc", ORANSIZ);
  const fixture = JSON.parse(readFileSync(join(process.cwd(), "tests", "fixtures", "foto", "okc-ozet-oransiz.json"), "utf8")) as { json: unknown };
  assert.deepEqual(rec.json, fixture.json);
  const doc = (a: ReturnType<typeof replayAnswer>) => (a.json as { documentType: string }).documentType;
  assert.equal(doc(replayAnswer("kasa-z", ORANSIZ)), "fiscal_z_report");
  assert.equal(doc(replayAnswer("kasa-pos", ORANSIZ)), "fiscal_z_report");
  assert.equal(doc(replayAnswer("fis", ORANSIZ)), "z_report");

  const r = normalizeOkc(KasaOkcRaw.parse(rec.json), { day: ORANSIZ_DAY, prev: { z: null } }, ANA_PARA_BICIMI);
  assert.equal(r.ok, true);
  assert.equal(r.values.okcVatTotal?.value, 210, "elle formun Toplam KDV önerisi ÖZET'ten");
  assert.equal(r.values.okcTotal?.value, 1810);
  assert.equal(r.values.okcCash?.value, 610);
  assert.equal(r.values.okcCard?.value, 1200);
  assert.equal(r.values.okcZNo?.value, "0011");
  for (const f of ["okcT1", "okcV1", "okcT10", "okcV10", "okcT20", "okcV20"] as const) assert.equal(r.values[f], undefined, `${f}: basılmayan oran uydurulmaz`);
  assert.deepEqual(r.okcVat, []);
  assert.ok(!r.checks.some((c) => c.level === "warn"), r.checks.map((c) => c.text).join(" | "));
  assert.ok(!Object.values(r.values).some((v) => v?.value === 119_603.94 || v?.value === 1_266_020), "kümülatif günün rakamı değildir");
});

test("okuma: ÖZET'teki TOPLAM KDV günün KDV'si olarak doğrulanır, kümülatif hiçbir alana gitmez", () => {
  const raw = KasaOkcRaw.parse(replayAnswer("kasa-okc", OZET).json);
  const r = normalizeOkc(raw, { day: DAY, prev: { z: null } }, ANA_PARA_BICIMI);
  assert.equal(r.ok, true);
  assert.equal(r.values.okcVatTotal?.value, 170);
  assert.equal(r.values.okcTotal?.value, 1670);
  assert.equal(r.values.okcT10?.value, 1430);
  assert.equal(r.values.okcV10?.value, 130);
  assert.equal(r.values.okcT20?.value, 240);
  assert.equal(r.values.okcV20?.value, 40);
  assert.equal(r.values.okcCash?.value, 520);
  assert.equal(r.values.okcCard?.value, 1150);
  for (const f of ["okcTotal", "okcVatTotal", "okcT10", "okcV10", "okcT20", "okcV20", "okcCash", "okcCard"] as const) {
    assert.equal(r.values[f]?.status, "confirmed", f);
  }
  assert.deepEqual(r.okcVat, [
    { rate: 10, total: 1430, vat: 130 },
    { rate: 20, total: 240, vat: 40 },
  ]);
  assert.ok(!r.checks.some((c) => c.level === "warn"), r.checks.map((c) => c.text).join(" | "));
  assert.ok(!Object.values(r.values).some((v) => v?.value === 119_393.94 || v?.value === 1_264_210), "kümülatif günün rakamı değildir");
});

// ——— AsilPOS günü: fotoğraf ↔ AsilPOS karşılaştırması (gözlemin belirtisini üreten yol) ———

const NOW = new Date("2026-11-28T00:30:00+03:00");
const NO_AMOUNT = { text: null, value: null, confidence: "low" as const };
/** Karşılaştırmada cihazın yalnız türü okunur (ayrı mali Z basıyor mu); rakamlar rapordan */
const okcOf = (provider: PosOkc["provider"], zReport: boolean, o: { cash: number; card: number; total: number; vat: PosOkc["vat"] }): PosOkc => ({
  provider,
  zReport,
  docs: 24,
  cash: o.cash,
  card: o.card,
  mealCard: 0,
  other: 0,
  total: o.total,
  voided: { count: 0, cash: 0, card: 0 },
  vat: o.vat,
});
const VAT = [
  { rate: 10, total: 1430, vat: 130 },
  { rate: 20, total: 240, vat: 40 },
];
/** AsilPOS'un 27 Kasım raporu: görseldeki Z'nin rakamları */
const REPORT: AsilposPhotoReport = { bankPos: null, okcZNo: "0010", okcTotal: 1670, okcCash: 520, okcCard: 1150, okcMealCard: 0, okcOther: 0, okcVat: VAT, asilposZNo: "0010" };
/** Ayrı mali Z basan cihaz (TokenX, Tuzla'nın Beko'su) ve Pavo (detaylı Z): satır ikisinde de aynı kurulur */
const DEVICES = [okcOf("tokenx", true, { cash: 520, card: 1150, total: 1670, vat: VAT }), okcOf("tokenkablo", true, { cash: 520, card: 1150, total: 1670, vat: VAT }), okcOf("pavo", false, { cash: 520, card: 1150, total: 1670, vat: VAT })];
const compare = (raw: KasaOkc, okc: PosOkc, day = DAY, report = REPORT) => asilposPhotoCheck({ day, reads: [{ photoId: 1, raw, error: null, source: "ai" }], bankPos: null, okc, report }, ANA_PARA_BICIMI, NOW);
const vatRow = (c: ReturnType<typeof compare>) => c.rows.find((r) => r.label === "Yazarkasa KDV");

test("AsilPOS günü: ÖZET'li Z'nin oranları okunduysa fotoğraf AsilPOS'la uyumlu", () => {
  const raw = KasaOkcRaw.parse(replayAnswer("kasa-okc", OZET).json);
  assert.deepEqual(cheapReadingProblems(raw, { expectBatches: false }), [], "ucuz okunuş tam: ikinci okuma istenmez");
  for (const okc of DEVICES) {
    const c = compare(raw, okc);
    assert.equal(c.state, "uyumlu", `${okc.provider}: ${JSON.stringify(c.rows)}`);
    assert.deepEqual(c.issues, []);
    const row = vatRow(c);
    assert.ok(row, JSON.stringify(c.rows));
    assert.deepEqual([plain(row.photo), plain(row.asilpos), row.ok], ["%10 130 ₺ · %20 40 ₺", "%10 130 ₺ · %20 40 ₺", true]);
    assert.ok(c.rows.some((r) => r.label === "Yazarkasa Z no" && r.photo === "0010" && r.ok), JSON.stringify(c.rows));
    assert.ok(!c.rows.some((r) => /119|1\.264/.test(r.photo)), "kümülatif karşılaştırmaya girmez");
  }
});

test("AsilPOS günü: karşılaştırma toplam KDV'ye değil oran dökümüne bakar", () => {
  const raw = KasaOkcRaw.parse(replayAnswer("kasa-okc", OZET).json);
  for (const okc of DEVICES) {
    // TOPLAM KDV okunmamış, oranlar tam: sonuç değişmez
    assert.equal(compare({ ...raw, totalVat: NO_AMOUNT }, okc).state, "uyumlu", okc.provider);
    // Oranlar eşleştirilmemiş (bir oranın KDV'si eksik): TOPLAM KDV okunmuş olsa da fark
    const half = compare({ ...raw, kdvGroups: raw.kdvGroups.map((g) => (g.rate === 10 ? { ...g, vat: NO_AMOUNT } : g)) }, okc);
    assert.equal(half.state, "fark", okc.provider);
    assert.deepEqual(half.issues.map(plain), ["Yazarkasa KDV: fotoğrafta %20 40 ₺; AsilPOS'ta %10 130 ₺ · %20 40 ₺"]);
    assert.equal(vatRow(half)?.unread, true);
    // Oran dökümü hiç okunmamış: gözlemdeki metin ("fotoğrafta yok")
    const none = compare({ ...raw, kdvGroups: [] }, okc);
    assert.equal(none.state, "fark", okc.provider);
    assert.deepEqual(none.issues.map(plain), ["Yazarkasa KDV: fotoğrafta yok; AsilPOS'ta %10 130 ₺ · %20 40 ₺"]);
    // AsilPOS'un Z no göndermediği gün: oranlar tam okunuşta Z no fotoğraftan yazılır, oran dökümü yokken ("fark") yazılmaz
    const noZNo: AsilposPhotoReport = { ...REPORT, okcZNo: null, asilposZNo: null };
    assert.equal(compare(raw, okc, DAY, noZNo).zNoFromPhoto, "0010", okc.provider);
    assert.equal(compare({ ...raw, kdvGroups: [] }, okc, DAY, noZNo).zNoFromPhoto, null, okc.provider);
  }
  // Ucuz okunuşta oran dökümünün eksikliği iç denetimde görünmez: güçlü modeli yalnız bu "fark" çağırır
  assert.deepEqual(cheapReadingProblems({ ...raw, kdvGroups: [] }, { expectBatches: false }), []);
});

test("AsilPOS günü: oran satırı basmayan kâğıtta TOPLAM KDV okunsa da bugün 'fark' (kalan iş; karşılaştırma bu dilimde değişmedi)", () => {
  const raw = KasaOkcRaw.parse(replayAnswer("kasa-okc", ORANSIZ).json);
  assert.equal(raw.totalVat.value, 210);
  assert.deepEqual(raw.kdvGroups, []);
  const vat = [
    { rate: 10, total: 1210, vat: 110 },
    { rate: 20, total: 600, vat: 100 },
  ];
  const report: AsilposPhotoReport = { bankPos: null, okcZNo: "0011", okcTotal: 1810, okcCash: 610, okcCard: 1200, okcMealCard: 0, okcOther: 0, okcVat: vat, asilposZNo: "0011" };
  for (const okc of [okcOf("tokenx", true, { cash: 610, card: 1200, total: 1810, vat }), okcOf("pavo", false, { cash: 610, card: 1200, total: 1810, vat })]) {
    const c = compare(raw, okc, ORANSIZ_DAY, report);
    // Toplam, nakit, kart ve Z no tutar; fark yalnız KDV satırından. Σ AsilPOS KDV'si (110 + 100) = fotoğraftaki TOPLAM KDV (210)
    assert.deepEqual(c.rows.filter((r) => !r.ok).map((r) => r.label), ["Yazarkasa KDV"], JSON.stringify(c.rows));
    assert.equal(c.state, "fark", okc.provider);
    assert.deepEqual(c.issues.map(plain), ["Yazarkasa KDV: fotoğrafta yok; AsilPOS'ta %10 110 ₺ · %20 100 ₺"]);
  }
});

test("yazarkasa doldurma kapısı kapalı kalır (canlı değerlendirmeye kadar)", () => {
  assert.equal(OKC_PREFILL_ENABLED, false);
});
