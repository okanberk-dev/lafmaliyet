// Geride kalan kasa sürümü (TUT-1 PR-6, panel payı; src/lib/asilpos/kasa-surum.ts): kasanın bildirdiği sürümün çözümü,
// sayısal karşılaştırma (0.7.0 < 0.12.0), kanalın okunması, bir günlük eşik ve zil metni. Tuzla ve Marina aynı kural.

import assert from "node:assert/strict";
import { test } from "node:test";

import { gerideKalanlar, gerideKalanMetni, kanalCoz, kbuildCoz, ksurumCoz, surumKarsilastir } from "../src/lib/asilpos/kasa-surum";

test("kasanın sürümü: biçim, sayısal karşılaştırma", () => {
  assert.equal(ksurumCoz("0.12.0"), "0.12.0");
  assert.equal(ksurumCoz(" 0.7.0 "), "0.7.0");
  for (const bad of [null, "", "0.12", "v0.12.0", "0.12.0-beta", "1.2.3.4", "<script>"]) assert.equal(ksurumCoz(bad), null, String(bad));
  assert.equal(surumKarsilastir("0.7.0", "0.12.0"), -1);
  assert.equal(surumKarsilastir("0.12.0", "0.12.0"), 0);
  assert.equal(surumKarsilastir("1.0.0", "0.99.9"), 1);
  assert.equal(surumKarsilastir("0.12.1", "0.12.0"), 1);
});

test("kanal: sürüm, derleme ve tarih; bozuksa null; kasanın derlemesi", () => {
  assert.deepEqual(kanalCoz({ v: 1, version: "0.12.0", date: "2026-12-02T22:52:19.000Z", build: 1796251939 }), { version: "0.12.0", build: 1796251939, date: "2026-12-02T22:52:19.000Z" });
  assert.equal(kanalCoz({ version: "0.12.0", date: "2026-12-02T22:52:19.000Z" }), null, "derlemesiz");
  assert.equal(kbuildCoz("1796251939"), 1796251939);
  for (const bad of [null, "", "12", "17962519391234", "1.5"]) assert.equal(kbuildCoz(bad), null, String(bad));
  assert.equal(kanalCoz({ version: "0.12", date: "2026-12-02T22:52:19.000Z" }), null);
  assert.equal(kanalCoz({ version: "0.12.0" }), null);
  assert.equal(kanalCoz(null), null);
});

test("geride kalanlar: derlemesi kanalınkinden eski olan, kanal iki günden eskiyse; derleme bilinmiyorsa yok; iki şube aynı kural", () => {
  const kanal = { version: "0.12.0", build: 1796251939, date: "2026-12-02T22:52:19.000Z" };
  const raporlar = [
    { branchId: "marina", name: "Marina", surum: "0.7.0", build: 1796150000, at: "2026-12-02T18:47:00.000Z" },
    { branchId: "tuzla", name: "Tuzla", surum: "0.12.0", build: 1796251939, at: "2026-12-04T06:00:00.000Z" },
  ];
  assert.deepEqual(gerideKalanlar(raporlar, kanal, new Date("2026-12-04T12:00:00Z")), [], "kanal iki günden yeni: uyarı yok");
  const late = new Date("2026-12-05T09:00:00Z");
  assert.deepEqual(gerideKalanlar([{ ...raporlar[0], build: null }], kanal, late), [], "derlemesini söylemeyen (eski) kasa için geride denmez");
  assert.deepEqual(
    gerideKalanlar(raporlar, kanal, late).map((k) => [k.branchId, k.surum, k.guncel]),
    [["marina", "0.7.0", "0.12.0"]],
  );
  assert.deepEqual(gerideKalanlar([{ ...raporlar[0], branchId: "tuzla", name: "Tuzla" }], kanal, late).map((k) => k.name), ["Tuzla"], "Tuzla da aynı kuralla");
  assert.deepEqual(gerideKalanlar(raporlar, null, late), [], "kanal okunamazsa uyarı yok");
  const m = gerideKalanMetni(gerideKalanlar(raporlar, kanal, late)[0], kanal);
  assert.equal(m.title, "Marina kasası eski sürümde (0.7.0)");
  assert.match(m.body, /^Güncel sürüm 0\.12\.0 \(3\sAralık'ta çıktı\)\./u);
});
