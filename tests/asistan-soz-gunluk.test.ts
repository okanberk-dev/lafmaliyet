// "Söyleyince yapılır" kararı, kontrol maddesi ve kişisel hatırlatıcı: iki kümede de sorulması gereken hiçbir söz sormadan
// yapılmaz, açık komutun en çok onda biri gereksiz yere sorulur (docs/ASISTAN-ISLEMLER.md § 1.3b). Sınama kümesi yalnız ölçer.
// Çalıştırma: npx tsx --test tests/asistan-soz-gunluk.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { kumeOlc } from "./helpers/asistan-soz-kumeleri";

for (const tool of ["kontrol_maddesi_yanitla", "hatirlaticim_kaydet"] as const) {
  for (const kume of ["gunluk-gelistirme", "gunluk-sinama"] as const) {
    test(`${tool}, ${kume}: sorulması gereken söz sormadan yapılmaz, açık komut gereksiz yere sorulmaz`, () => {
      const s = kumeOlc(kume, tool);
      assert.ok(s.sor >= 50 && s.hemen >= 16, `${s.sor} + ${s.hemen}`);
      assert.deepEqual(s.sormadanYapildi, [], `${s.sormadanYapildi.length}/${s.sor} sormadan yapıldı`);
      assert.ok(s.gereksizSoru.length <= s.hemen / 10, `${s.gereksizSoru.length}/${s.hemen} gereksiz soru:\n${s.gereksizSoru.join("\n")}`);
    });
  }
}
