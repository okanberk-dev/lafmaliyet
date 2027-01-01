// "Söyleyince yapılır" kararı, sınama kümesi: sorulması gereken hiçbir söz sormadan yapılmaz, açık komutun en çok onda biri
// gereksiz yere sorulur (docs/ASISTAN-ISLEMLER.md § 1.3a).
// Çalıştırma: npx tsx --test tests/asistan-soz-sinama.test.ts

import { test } from "node:test";

import { kumeOlc, kumeTutar, SECILI } from "./helpers/asistan-soz-kumeleri";

for (const secili of SECILI) {
  test(`sınama kümesi (${secili === "tumu" ? "Tümü" : "tek şube"} seçili): sorulması gereken söz sormadan yapılmaz, açık komut gereksiz yere sorulmaz`, () => {
    kumeTutar(kumeOlc("sinama", secili), 120, 60);
  });
}
