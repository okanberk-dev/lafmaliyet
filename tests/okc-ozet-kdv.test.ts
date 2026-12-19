// Banka POS Z'sinin ÖZET bölümündeki "TOPLAM KDV" (27 Kasım gözlemi: okunmadı, "fotoğrafta yok"; fotoğraf AsilPOS'tan
// "farklı" çıktı). İstemler (OKC_TASK, OKC_SHORT_TASK) satırı adıyla söyler, kümülatifini (KÜM. TOPLAM KDV) dışarıda
// bırakır; sentetik görselin (scripts/foto-eval/make-images.py yazarkasa-z-ozet.jpg) kayıtlı yanıtı AI_REPLAY'de ölçüsüyle
// seçilir ve okuma kodu ondan günün KDV'sini doğrular. Canlı ölçüm scripts/foto-eval'in "yazarkasa-z-ozet…"
// durumlarıyla (anahtar ister). Yazarkasa doldurma kapısı kapalı kalır.
// Çalıştırma: npx tsx --test tests/okc-ozet-kdv.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { OKC_PREFILL_ENABLED } from "../src/lib/okc-z";
import { normalizeOkc } from "../src/lib/photo-read/okc";
import { OKC_SHORT_TASK, OKC_TASK } from "../src/lib/photo-read/prompts";
import { KasaOkcRaw } from "../src/lib/photo-read/schemas";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { replayAnswer } from "../src/server/ai/replay";

const DAY = "2026-11-27";
/** make-images.py'nin yazarkasa-z-ozet.jpg'sinin ölçüsü (1600 px'e küçültülmüş; replay.ts IMAGES) */
const OZET = { width: 864, height: 1283 };
/** Öbür deneme görsellerinin ölçüleri: ÖZET'li görsel bunlardan biriyle karışmamalı (pavo-detayli-z.jpg 864x1247) */
const OTHER_SIZES = ["864x1390", "768x965", "864x1069", "864x862", "731x1600", "864x1247", "864x891", "668x1600", "864x962", "864x855", "864x1033", "517x1600", "930x867"];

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

test("ucuz istem: TOPLAM KDV (ÖZET) ve kümülatif yasağı; hâlâ güçlününkünün yarısından kısa", () => {
  const short = OKC_SHORT_TASK(DAY);
  assert.match(line(short, "- kdvGroups:"), /totalVat: TOPKDV or TOPLAM KDV \(ÖZET section\), never a KÜM\. line\./);
  assert.ok(short.length * 2 < OKC_TASK(DAY).length, `${short.length} / ${OKC_TASK(DAY).length}`);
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

test("yazarkasa doldurma kapısı kapalı kalır (canlı değerlendirmeye kadar)", () => {
  assert.equal(OKC_PREFILL_ENABLED, false);
});
