// "Söyleyince yapılır" kararı, geliştirme kümesi: sorulması gereken hiçbir söz sormadan yapılmaz, açık komutun en çok onda biri
// gereksiz yere sorulur (docs/ASISTAN-ISLEMLER.md § 1.3a).
// Çalıştırma: npx tsx --test tests/asistan-soz-gelistirme.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { kumeOlc } from "./helpers/asistan-soz-kumeleri";

test("geliştirme kümesi: sorulması gereken söz sormadan yapılmaz, açık komut gereksiz yere sorulmaz", () => {
  const s = kumeOlc("gelistirme");
  assert.ok(s.sor >= 120 && s.hemen >= 60, `${s.sor} + ${s.hemen}`);
  assert.deepEqual(s.sormadanYapildi, [], `${s.sormadanYapildi.length}/${s.sor} sormadan yapıldı`);
  assert.ok(s.gereksizSoru.length <= s.hemen / 10, `${s.gereksizSoru.length}/${s.hemen} gereksiz soru:\n${s.gereksizSoru.join("\n")}`);
});
